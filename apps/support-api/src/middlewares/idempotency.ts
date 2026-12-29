import type { NextFunction, Request, Response } from 'express';
import { idempotencyKeySchema } from '@support-system/contracts';
import { AppErrors } from '@support-system/result';
import { hashRequest } from '@/utils/idempotency.js';

/**
 * Reads the optional Idempotency-Key header into `req.idempotency`. The service
 * claims it inside its own transaction (see `runOnce`), so a dropped connection
 * or a crash can never leave the key and the data disagreeing.
 */
export function idempotency(options: { scopePrefix: string }) {
  return (req: Request, _res: Response, next: NextFunction): void => {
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

    req.idempotency = {
      scope: `${options.scopePrefix}:${req.user ? `user:${req.user.id}` : 'anonymous'}`,
      key: parsedKey.data,
      requestHash: hashRequest({
        method: req.method,
        path: `${req.baseUrl}${req.path}`,
        body: req.body ?? {},
        file: req.uploadedAttachment && {
          name: req.uploadedAttachment.originalName,
          type: req.uploadedAttachment.mimeType,
          size: req.uploadedAttachment.sizeBytes,
        },
      }),
    };
    next();
  };
}
