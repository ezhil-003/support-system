import type { Request, Response, NextFunction } from 'express';
import {
  AppErrors,
  ExternalServiceError,
  RateLimitedError,
  ValidationError,
  httpStatusOf,
  isAppError,
  toLogPayload,
} from '@support-system/result';
import appLogger from '@/utils/logger.js';
import config from '@/config/environment.js';

interface BodyParserLikeError {
  type?: string;
  status?: number;
  statusCode?: number;
}

function normalizeError(err: unknown): unknown {
  if (isAppError(err)) {
    return err;
  }

  if (typeof err === 'object' && err !== null) {
    const bodyErr = err as BodyParserLikeError;
    if (err instanceof SyntaxError && bodyErr.type === 'entity.parse.failed') {
      return AppErrors.validation('Malformed JSON body');
    }
    if (bodyErr.type === 'entity.too.large') {
      return AppErrors.validation('Request body too large');
    }
  }

  return err;
}

function safeServerMessage(code: string): string {
  switch (code) {
    case 'EXTERNAL_SERVICE_ERROR':
      return 'External service unavailable';
    default:
      return 'Internal Server Error';
  }
}

/**
 * What a client may be told about an error. It records the error on the request
 * log too, so a streamed response reports failures the same way as a plain one.
 */
export function describeError(err: unknown) {
  const normalized = normalizeError(err);
  const payload = toLogPayload(normalized);
  const status = httpStatusOf(normalized);

  appLogger.current().error(normalized).status(status);

  const message =
    status >= 500 && !config.isDevelopment
      ? safeServerMessage(payload.code)
      : payload.message || 'Internal Server Error';

  const details =
    normalized instanceof ValidationError &&
    normalized.issues !== undefined &&
    normalized.issues.length > 0
      ? normalized.issues
      : undefined;

  return {
    status,
    retryAfterSeconds:
      normalized instanceof RateLimitedError
        ? normalized.retryAfterSeconds
        : undefined,
    error: {
      code: payload.code,
      message,
      ...(details ? { details } : {}),
      ...(config.isDevelopment &&
      !(normalized instanceof ExternalServiceError) &&
      payload.cause?.stack
        ? { stack: payload.cause.stack }
        : {}),
    },
  };
}

const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const { status, retryAfterSeconds, error } = describeError(err);
  if (retryAfterSeconds !== undefined) {
    res.setHeader('Retry-After', String(retryAfterSeconds));
  }
  res.status(status).json({ success: false, error });
};

export default errorHandler;
