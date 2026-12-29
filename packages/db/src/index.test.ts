import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { db, users } from './index.js';

describe('@support-system/db', () => {
  it('exposes the Drizzle schema tables via dot notation', () => {
    const database = db();
    expect(database.isConnected()).toBe(false);
    expect(database.schema().users).toBe(users);
  });

  it('returns a DatabaseError Result when querying before connect()', async () => {
    const database = db();
    const health = await database.health().check();
    expect(health.isErr()).toBe(true);
    if (health.isErr()) {
      expect(health.error._tag).toBe('DatabaseError');
      expect(health.error.operation).toBe('health.check');
    }

    const queryResult = await database.query(
      async (client, schema) => client.select().from(schema.users),
      'users.list',
    );
    expect(queryResult.isErr()).toBe(true);
    if (queryResult.isErr()) {
      expect(queryResult.error.operation).toBe('users.list');
    }
  });

  it('reports a dropped idle connection instead of crashing the process', () => {
    const pool = new pg.Pool();
    const seen: string[] = [];
    db()
      .withPoolErrorHandler((error) => seen.push(error.message))
      .fromPool(pool);

    // EventEmitter throws here when nobody listens for 'error'.
    pool.emit('error', new Error('terminating connection'), {} as never);
    expect(seen).toEqual(['terminating connection']);
  });
});
