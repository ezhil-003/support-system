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
import { deleteFilePathBestEffort } from '@/utils/storage.js';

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

const errorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  // Never leave orphan uploaded files on disk when a request fails validation/auth/DB.
  if (req.file?.path) {
    void deleteFilePathBestEffort(req.file.path);
  }

  if (res.headersSent) {
    next(err);
    return;
  }

  const normalized = normalizeError(err);
  const payload = toLogPayload(normalized);
  const status = httpStatusOf(normalized);

  if (
    normalized instanceof RateLimitedError &&
    normalized.retryAfterSeconds !== undefined
  ) {
    res.setHeader('Retry-After', String(normalized.retryAfterSeconds));
  }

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

  res.status(status).json({
    success: false,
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
  });
};

export default errorHandler;
