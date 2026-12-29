import type { Request, Response } from 'express';
import type { z } from 'zod';
import type { Result } from '@support-system/result';
import { AppErrors, type AppError } from '@support-system/result';
import { describeError } from '@/middlewares/errorHandler.js';

export function wantsEventStream(req: Request): boolean {
  return req.headers.accept?.includes('text/event-stream') ?? false;
}

/**
 * Runs `work`, sending a `stage` event for each step it reports, then one
 * `result` or `error` event. What the model writes is never streamed: an answer
 * is only sent once it has passed every check.
 */
export async function sendProgress<T extends z.ZodType, S extends string>(
  res: Response,
  dataSchema: T,
  work: (onStage: (stage: S) => void) => Promise<Result<z.input<T>, AppError>>,
): Promise<void> {
  const send = (event: string, data: unknown) => {
    if (!res.headersSent) {
      res.status(200).set({
        'content-type': 'text/event-stream; charset=utf-8',
        // `no-transform` keeps the compression middleware from buffering.
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
      });
    }
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const result = await work((stage) => send('stage', { stage }));
  if (result.isErr()) {
    // Before the first event this can still be an ordinary HTTP error.
    if (!res.headersSent) throw result.error;
    const { error, retryAfterSeconds } = describeError(result.error);
    send('error', { ...error, retryAfterSeconds });
  } else {
    const parsed = dataSchema.safeParse(result.value);
    if (!parsed.success) {
      const invalid = AppErrors.internal(
        'Outgoing response failed contract validation',
      );
      if (!res.headersSent) throw invalid;
      send('error', describeError(invalid).error);
    } else {
      send('result', parsed.data);
    }
  }
  res.end();
}
