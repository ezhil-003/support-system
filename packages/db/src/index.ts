import {
  AppErrors,
  err,
  isAppError,
  ok,
  type AppError,
  type DatabaseError,
  type Result,
} from '@support-system/result';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg, { type PoolConfig } from 'pg';
import * as schema from './schema/index.js';

export type DatabaseClient = NodePgDatabase<typeof schema>;
export type DatabaseTransaction = Parameters<
  Parameters<DatabaseClient['transaction']>[0]
>[0];

/** One finished `query()` or `tx()` call. Never carries SQL text or values. */
export interface DbOperationEntry {
  operation: string;
  kind: 'query' | 'transaction';
  durationMs: number;
  ok: boolean;
}
export type DbOperationLogger = (entry: DbOperationEntry) => void;
export type DbPoolErrorHandler = (error: Error) => void;

export interface DatabaseConnectOptions extends Omit<
  PoolConfig,
  'connectionString'
> {
  connectionString?: string;
}

export class DatabaseBuilder {
  private poolInstance?: pg.Pool;
  private clientInstance?: DatabaseClient;
  private operationLogger?: DbOperationLogger;
  private poolErrorHandler?: DbPoolErrorHandler;

  connect(
    connectionString: string,
    options?: Omit<PoolConfig, 'connectionString'>,
  ): this {
    return this.fromPool(
      new pg.Pool({
        connectionString,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
        ...options,
      }),
    );
  }

  fromPool(pool: pg.Pool): this {
    // Without a listener, one dropped idle connection (a database restart)
    // is an unhandled 'error' event and ends the process. The pool already
    // discards that client, so reporting it is enough.
    pool.on('error', (error) => this.poolErrorHandler?.(error));
    this.poolInstance = pool;
    this.clientInstance = drizzle(pool, { schema });
    return this;
  }

  withLogger(handler: DbOperationLogger): this {
    this.operationLogger = handler;
    return this;
  }

  withPoolErrorHandler(handler: DbPoolErrorHandler): this {
    this.poolErrorHandler = handler;
    return this;
  }

  isConnected(): boolean {
    return this.clientInstance !== undefined && this.poolInstance !== undefined;
  }

  schema(): typeof schema {
    return schema;
  }

  pool(): pg.Pool {
    if (!this.poolInstance) {
      throw AppErrors.database('Database pool is not initialized', {
        operation: 'pool',
      });
    }
    return this.poolInstance;
  }

  client(): DatabaseClient {
    if (!this.clientInstance) {
      throw AppErrors.database('Database client is not initialized', {
        operation: 'client',
      });
    }
    return this.clientInstance;
  }

  health() {
    return {
      check: async (): Promise<
        Result<{ ok: true; latencyMs: number }, DatabaseError>
      > => {
        if (!this.clientInstance) {
          return err(
            AppErrors.database('Database client is not initialized', {
              operation: 'health.check',
            }),
          );
        }
        const start = Date.now();
        try {
          await this.clientInstance.execute(sql`select 1`);
          return ok({ ok: true, latencyMs: Date.now() - start });
        } catch (cause) {
          return err(
            AppErrors.database('Database health check failed', {
              operation: 'health.check',
              cause,
            }),
          );
        }
      },
    };
  }

  async query<T>(
    fn: (client: DatabaseClient, dbSchema: typeof schema) => Promise<T>,
    operation = 'query',
  ): Promise<Result<T, AppError>> {
    return this.run('query', operation, (client) => fn(client, schema));
  }

  /**
   * Any throw rolls back. An `AppError` thrown inside comes back unchanged, so a
   * business rule can stop a transaction halfway and still give its own answer.
   */
  async tx<T>(
    fn: (tx: DatabaseTransaction, dbSchema: typeof schema) => Promise<T>,
    operation = 'transaction',
  ): Promise<Result<T, AppError>> {
    return this.run('transaction', operation, (client) =>
      client.transaction((trx) => fn(trx, schema)),
    );
  }

  private async run<T>(
    kind: DbOperationEntry['kind'],
    operation: string,
    exec: (client: DatabaseClient) => Promise<T>,
  ): Promise<Result<T, AppError>> {
    if (!this.clientInstance) {
      return err(
        AppErrors.database('Database client is not initialized', {
          operation,
        }),
      );
    }
    const start = performance.now();
    const report = (succeeded: boolean) =>
      this.operationLogger?.({
        operation,
        kind,
        durationMs: Math.round((performance.now() - start) * 10) / 10,
        ok: succeeded,
      });
    try {
      const value = await exec(this.clientInstance);
      report(true);
      return ok(value);
    } catch (cause) {
      if (isAppError(cause)) {
        report(true);
        return err(cause);
      }
      report(false);
      return err(
        AppErrors.database(`Database ${kind} "${operation}" failed`, {
          operation,
          cause,
        }),
      );
    }
  }

  async close(): Promise<Result<void, DatabaseError>> {
    if (!this.poolInstance) {
      return ok(undefined);
    }
    try {
      await this.poolInstance.end();
      this.poolInstance = undefined;
      this.clientInstance = undefined;
      return ok(undefined);
    } catch (cause) {
      return err(
        AppErrors.database('Failed to close database pool', {
          operation: 'close',
          cause,
        }),
      );
    }
  }
}

export function db(): DatabaseBuilder {
  return new DatabaseBuilder();
}

export function extractPgErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 6 && current !== null && current !== undefined;
    depth += 1
  ) {
    if (typeof current === 'object') {
      if (
        'code' in current &&
        typeof current.code === 'string' &&
        /^[0-9A-Z]{5}$/.test(current.code)
      ) {
        return current.code;
      }
      if ('cause' in current) {
        current = current.cause;
        continue;
      }
    }
    break;
  }
  return undefined;
}

export function isPgUniqueViolation(error: unknown): boolean {
  return extractPgErrorCode(error) === '23505';
}

export * from './schema/index.js';
export {
  sql,
  eq,
  ne,
  and,
  or,
  desc,
  asc,
  ilike,
  inArray,
  notInArray,
  isNull,
  isNotNull,
  gt,
  gte,
  lt,
  lte,
  count,
  cosineDistance,
  type SQL,
} from 'drizzle-orm';
