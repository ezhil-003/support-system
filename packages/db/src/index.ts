import {
  AppErrors,
  err,
  ok,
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
export type DbLogger = (entry: {
  operation: string;
  query?: string;
  params?: unknown[];
}) => void;

export interface DatabaseConnectOptions extends Omit<
  PoolConfig,
  'connectionString'
> {
  connectionString?: string;
}

export class DatabaseBuilder {
  private poolInstance?: pg.Pool;
  private clientInstance?: DatabaseClient;
  private logHandler?: DbLogger;

  connect(
    connectionString: string,
    options?: Omit<PoolConfig, 'connectionString'>,
  ): this {
    this.poolInstance = new pg.Pool({
      connectionString,
      max: options?.max ?? 10,
      idleTimeoutMillis: options?.idleTimeoutMillis ?? 30_000,
      connectionTimeoutMillis: options?.connectionTimeoutMillis ?? 5_000,
      ...options,
    });
    this.clientInstance = drizzle(this.poolInstance, {
      schema,
      logger: this.logHandler
        ? {
            logQuery: (query, params) => {
              this.logHandler?.({ operation: 'db.query', query, params });
            },
          }
        : false,
    });
    return this;
  }

  fromPool(pool: pg.Pool): this {
    this.poolInstance = pool;
    this.clientInstance = drizzle(pool, {
      schema,
      logger: this.logHandler
        ? {
            logQuery: (query, params) => {
              this.logHandler?.({ operation: 'db.query', query, params });
            },
          }
        : false,
    });
    return this;
  }

  withLogger(handler: DbLogger): this {
    this.logHandler = handler;
    if (this.poolInstance) {
      this.clientInstance = drizzle(this.poolInstance, {
        schema,
        logger: {
          logQuery: (query, params) => {
            handler({ operation: 'db.query', query, params });
          },
        },
      });
    }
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
  ): Promise<Result<T, DatabaseError>> {
    if (!this.clientInstance) {
      return err(
        AppErrors.database('Database client is not initialized', {
          operation,
        }),
      );
    }
    try {
      return ok(await fn(this.clientInstance, schema));
    } catch (cause) {
      return err(
        AppErrors.database(`Database operation "${operation}" failed`, {
          operation,
          cause,
        }),
      );
    }
  }

  async tx<T>(
    fn: (tx: DatabaseTransaction, dbSchema: typeof schema) => Promise<T>,
    operation = 'transaction',
  ): Promise<Result<T, DatabaseError>> {
    if (!this.clientInstance) {
      return err(
        AppErrors.database('Database client is not initialized', {
          operation,
        }),
      );
    }
    try {
      return ok(
        await this.clientInstance.transaction(async (trx) => fn(trx, schema)),
      );
    } catch (cause) {
      return err(
        AppErrors.database(`Database transaction "${operation}" failed`, {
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
} from 'drizzle-orm';
