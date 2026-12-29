import { db } from '@support-system/db';
import { ok, type DatabaseError, type Result } from '@support-system/result';
import appLogger from '@/utils/logger.js';

export type DatabaseInitState =
  | { status: 'connected'; latencyMs: number }
  | { status: 'unconfigured' };

export const database = db().withLogger((entry) => {
  appLogger.current().business('db', {
    last_operation: entry.operation,
  });
});

export async function initDatabase(
  connectionString?: string,
): Promise<Result<DatabaseInitState, DatabaseError>> {
  if (!connectionString) {
    return ok({ status: 'unconfigured' });
  }

  if (!database.isConnected()) {
    database.connect(connectionString);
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
