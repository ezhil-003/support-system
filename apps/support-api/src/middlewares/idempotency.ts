import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { idempotencyKeySchema } from '@support-system/contracts';
import { and, eq, idempotencyKeys, lte } from '@support-system/db';
import { AppErrors } from '@support-system/result';
import { Constants } from '@/config/constants.js';
import database from '@/utils/db.js';
import appLogger from '@/utils/logger.js';

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    .join(',')}}`;
}

function computeRequestHash(req: Request): string {
  const fileMeta = req.file
    ? {
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size,
      }
    : undefined;
  const payload = `${req.method}:${req.baseUrl}${req.path}:${stableStringify({
    body: req.body ?? {},
    file: fileMeta,
  })}`;
  return createHash('sha256').update(payload).digest('hex');
}

export interface IdempotencyOptions {
  scopePrefix: string;
  ttlMs?: number;
}

export function idempotency(options: IdempotencyOptions) {
  const ttlMs = options.ttlMs ?? Constants.IDEMPOTENCY.TTL_MS;

  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const rawKey = req.headers['idempotency-key'];
    if (rawKey === undefined) {
      next();
      return;
    }

    const parsedKey = idempotencyKeySchema.safeParse(rawKey);
    if (!parsedKey.success) {
      throw AppErrors.validation('Validation failed', {
        issues: [
          {
            path: 'headers.idempotency-key',
            message:
              parsedKey.error.issues[0]?.message ?? 'Invalid Idempotency-Key',
          },
        ],
      });
    }

    const key = parsedKey.data;
    const actorScope = req.user ? `user:${req.user.id}` : 'anonymous';
    const scope = `${options.scopePrefix}:${actorScope}`;
    const requestHash = computeRequestHash(req);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);

    // Atomic ACID claim: remove any expired key, then try INSERT ... ON CONFLICT DO NOTHING.
    const claim = await database.tx(async (tx) => {
      await tx
        .delete(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.scope, scope),
            eq(idempotencyKeys.key, key),
            lte(idempotencyKeys.expiresAt, now),
          ),
        );

      const inserted = await tx
        .insert(idempotencyKeys)
        .values({
          scope,
          key,
          requestHash,
          status: 'in_progress',
          expiresAt,
        })
        .onConflictDoNothing({
          target: [idempotencyKeys.scope, idempotencyKeys.key],
        })
        .returning({ id: idempotencyKeys.id });

      if (inserted[0]) {
        return { acquired: true as const, id: inserted[0].id };
      }

      const existing = await tx
        .select()
        .from(idempotencyKeys)
        .where(
          and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)),
        )
        .limit(1);

      return { acquired: false as const, existing: existing[0] };
    }, 'idempotency.claim');

    if (claim.isErr()) {
      throw claim.error;
    }

    if (!claim.value.acquired) {
      const existing = claim.value.existing;
      if (!existing) {
        throw AppErrors.conflict(
          'A request with this Idempotency-Key is already in progress',
          { resource: 'idempotency_key', field: 'Idempotency-Key' },
        );
      }

      if (existing.requestHash !== requestHash) {
        throw AppErrors.conflict(
          'Idempotency-Key was already used with a different request payload',
          { resource: 'idempotency_key', field: 'Idempotency-Key' },
        );
      }

      if (existing.status === 'in_progress') {
        throw AppErrors.conflict(
          'A request with this Idempotency-Key is already in progress',
          { resource: 'idempotency_key', field: 'Idempotency-Key' },
        );
      }

      appLogger.current().business('idempotency', {
        scope: options.scopePrefix,
        outcome: 'replayed',
      });
      res.setHeader('Idempotency-Replayed', 'true');
      res
        .status(existing.responseStatus ?? Constants.HTTP_STATUS.OK)
        .json(existing.responseBody);
      return;
    }

    const recordId = claim.value.id;
    let settled = false;

    const releaseLock = async () => {
      await database.query(
        async (client) =>
          client
            .delete(idempotencyKeys)
            .where(eq(idempotencyKeys.id, recordId)),
        'idempotency.release',
      );
    };

    const originalJson = res.json.bind(res);

    res.json = ((body: unknown) => {
      if (settled) {
        return originalJson(body);
      }
      settled = true;

      const statusCode = res.statusCode;
      const shouldCache = statusCode >= 200 && statusCode < 300;

      const finalize = shouldCache
        ? database.query(
            async (client) =>
              client
                .update(idempotencyKeys)
                .set({
                  status: 'completed',
                  responseStatus: statusCode,
                  responseBody: body as Record<string, unknown>,
                })
                .where(eq(idempotencyKeys.id, recordId)),
            'idempotency.complete',
          )
        : releaseLock();

      void finalize
        .catch((cause: unknown) => {
          appLogger
            .wide('idempotency.finalize_failed')
            .error(
              AppErrors.internal('Failed to finalize idempotency key', cause),
            )
            .emit('error');
        })
        .finally(() => {
          originalJson(body);
        });

      return res;
    }) as Response['json'];

    res.on('close', () => {
      if (!settled) {
        settled = true;
        void releaseLock();
      }
    });

    next();
  };
}
