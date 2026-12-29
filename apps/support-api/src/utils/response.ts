import type { Response } from 'express';
import type { z } from 'zod';
import {
  paginatedEnvelopeSchema,
  successEnvelopeSchema,
  type PaginationMeta,
} from '@support-system/contracts';
import { AppErrors } from '@support-system/result';
import { Constants } from '@/config/constants.js';
import type { Replayable } from '@/utils/idempotency.js';
import appLogger from '@/utils/logger.js';

export function sendValidated<T extends z.ZodType>(
  res: Response,
  status: number,
  dataSchema: T,
  data: z.input<T>,
): void {
  const envelopeSchema = successEnvelopeSchema(dataSchema);
  const parsed = envelopeSchema.safeParse({
    success: true,
    data,
  });

  if (!parsed.success) {
    throw AppErrors.internal('Outgoing response failed contract validation', {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  res.status(status).json(parsed.data);
}

/** 201 for a write that may be the replay of an earlier identical request. */
export function sendCreated<T extends z.ZodType>(
  res: Response,
  dataSchema: T,
  result: Replayable<z.input<T>>,
): void {
  if (result.replayed) {
    appLogger.current().set('idempotent_replay', true);
    res.setHeader('Idempotency-Replayed', 'true');
  }
  sendValidated(res, Constants.HTTP_STATUS.CREATED, dataSchema, result.data);
}

export function sendValidatedPaginated<T extends z.ZodType>(
  res: Response,
  status: number,
  itemSchema: T,
  data: ReadonlyArray<z.input<T>>,
  meta: PaginationMeta,
): void {
  const envelopeSchema = paginatedEnvelopeSchema(itemSchema);
  const parsed = envelopeSchema.safeParse({
    success: true,
    data,
    meta,
  });

  if (!parsed.success) {
    throw AppErrors.internal(
      'Outgoing paginated response failed contract validation',
      {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    );
  }

  res.status(status).json(parsed.data);
}
