import { db } from '@support-system/db';
import {
  AppErrors,
  ok,
  type DatabaseError,
  type Result,
} from '@support-system/result';
import appLogger from '@/utils/logger.js';

export type DatabaseInitState =
  | { status: 'connected'; latencyMs: number }
  | { status: 'unconfigured' };

/** Longest any statement, lock wait or idle transaction may hold resources. */
const SESSION_LIMITS_SQL = [
  "SET statement_timeout = '15s'",
  "SET lock_timeout = '5s'",
  "SET idle_in_transaction_session_timeout = '15s'",
].join('; ');

export const database = db()
  .withLogger((entry) => {
    appLogger
      .current()
      .increment('db', {
        operations: 1,
        duration_ms: entry.durationMs,
        failures: entry.ok ? 0 : 1,
      })
      .business('db', { last_operation: entry.operation });
  })
  .withPoolErrorHandler((error) => {
    appLogger
      .wide('db.connection_lost')
      .error(
        AppErrors.database('Idle database connection lost', { cause: error }),
      )
      .emit('error');
  });

export async function initDatabase(
  connectionString?: string,
): Promise<Result<DatabaseInitState, DatabaseError>> {
  if (!connectionString) {
    return ok({ status: 'unconfigured' });
  }

  if (!database.isConnected()) {
    // Set per connection, not as startup options: poolers such as PgBouncer
    // refuse unknown startup options.
    database.connect(connectionString, {
      onConnect: async (client) => {
        await client.query(SESSION_LIMITS_SQL);
      },
    });
  }

  const health = await database.health().check();
  if (health.isErr()) {
    return health;
  }

  return ok({
    status: 'connected',
    latencyMs: health.value.latencyMs,
  });
}

export default database;
