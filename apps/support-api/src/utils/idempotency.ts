import { createHmac } from 'node:crypto';
import {
  and,
  eq,
  idempotencyKeys,
  lte,
  type DatabaseTransaction,
} from '@support-system/db';
import { AppErrors } from '@support-system/result';
import config from '@/config/environment.js';
import { Constants } from '@/config/constants.js';

export interface IdempotencyRequest {
  scope: string;
  key: string;
  requestHash: string;
}

/** A write's result, and whether it came from an earlier identical request. */
export interface Replayable<T> {
  data: T;
  replayed: boolean;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).toSorted(([a], [b]) => (a < b ? -1 : 1)),
        )
      : item,
  );
}

/**
 * Request bodies can hold a password, so the stored fingerprint is keyed with a
 * server secret: a leaked table can't be used to guess the body offline.
 */
export function hashRequest(payload: unknown): string {
  const key = createHmac('sha256', config.jwt.secret)
    .update('idempotency-request-hash')
    .digest();
  return createHmac('sha256', key)
    .update(stableStringify(payload))
    .digest('hex');
}

/**
 * Runs `work` at most once per Idempotency-Key. The key is claimed, and its
 * result stored, in the caller's own transaction: both commit or neither does.
 * A concurrent duplicate waits on the unique index until the first request
 * commits (then replays it) or rolls back (then does the work itself).
 *
 * `work` must throw to fail: returning would record the failure as the result.
 */
export async function runOnce<T>(
  tx: DatabaseTransaction,
  request: IdempotencyRequest | undefined,
  work: () => Promise<T>,
): Promise<Replayable<T>> {
  if (!request) {
    return { data: await work(), replayed: false };
  }

  const { scope, key, requestHash } = request;
  const sameKey = and(
    eq(idempotencyKeys.scope, scope),
    eq(idempotencyKeys.key, key),
  );
  const now = new Date();

  await tx
    .delete(idempotencyKeys)
    .where(and(sameKey, lte(idempotencyKeys.expiresAt, now)));

  const [claimed] = await tx
    .insert(idempotencyKeys)
    .values({
      scope,
      key,
      requestHash,
      expiresAt: new Date(now.getTime() + Constants.IDEMPOTENCY.TTL_MS),
    })
    .onConflictDoNothing({
      target: [idempotencyKeys.scope, idempotencyKeys.key],
    })
    .returning({ id: idempotencyKeys.id });

  if (!claimed) {
    const [existing] = await tx
      .select({
        requestHash: idempotencyKeys.requestHash,
        responseBody: idempotencyKeys.responseBody,
      })
      .from(idempotencyKeys)
      .where(sameKey)
      .limit(1);

    if (!existing || existing.requestHash !== requestHash) {
      throw AppErrors.conflict(
        'Idempotency-Key was already used with a different request payload',
        { resource: 'idempotency_key', field: 'Idempotency-Key' },
      );
    }
    // Written by this same function and re-validated against the response
    // contract before it is sent.
    return { data: existing.responseBody as T, replayed: true };
  }

  const data = await work();
  await tx
    .update(idempotencyKeys)
    .set({
      status: 'completed',
      responseStatus: Constants.HTTP_STATUS.CREATED,
      responseBody: data,
    })
    .where(eq(idempotencyKeys.id, claimed.id));
  return { data, replayed: false };
}
