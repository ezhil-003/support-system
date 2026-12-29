import { TaggedError } from 'better-result';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'DATABASE_ERROR'
  | 'EXTERNAL_SERVICE_ERROR'
  | 'INTERNAL_ERROR';

export interface StructuredErrorLog {
  type: string;
  code: ErrorCode;
  message: string;
  http_status: number;
  context?: Record<string, unknown>;
  cause?: SerializedCause;
}

export interface SerializedCause {
  type: string;
  message: string;
  stack?: string;
  db?: { code: string; constraint?: string; table?: string; column?: string };
}

export class ValidationError extends TaggedError('ValidationError')<{
  message: string;
  field?: string;
  issues?: ReadonlyArray<{ path: string; message: string }>;
}> {
  readonly code = 'VALIDATION_ERROR' as const;
  readonly httpStatus = 400 as const;
}

export class UnauthorizedError extends TaggedError('UnauthorizedError')<{
  message: string;
  reason?: string;
}> {
  readonly code = 'UNAUTHORIZED' as const;
  readonly httpStatus = 401 as const;
}

export class ForbiddenError extends TaggedError('ForbiddenError')<{
  message: string;
  resource?: string;
  action?: string;
}> {
  readonly code = 'FORBIDDEN' as const;
  readonly httpStatus = 403 as const;
}

export class NotFoundError extends TaggedError('NotFoundError')<{
  message: string;
  resource: string;
  resourceId?: string | number;
}> {
  readonly code = 'NOT_FOUND' as const;
  readonly httpStatus = 404 as const;
}

export class ConflictError extends TaggedError('ConflictError')<{
  message: string;
  resource?: string;
  field?: string;
}> {
  readonly code = 'CONFLICT' as const;
  readonly httpStatus = 409 as const;
}

export class RateLimitedError extends TaggedError('RateLimitedError')<{
  message: string;
  retryAfterSeconds?: number;
}> {
  readonly code = 'RATE_LIMITED' as const;
  readonly httpStatus = 429 as const;
}

export class DatabaseError extends TaggedError('DatabaseError')<{
  message: string;
  operation?: string;
  cause?: unknown;
}> {
  readonly code = 'DATABASE_ERROR' as const;
  readonly httpStatus = 500 as const;
}

export class ExternalServiceError extends TaggedError('ExternalServiceError')<{
  message: string;
  service: string;
  statusCode?: number;
  cause?: unknown;
}> {
  readonly code = 'EXTERNAL_SERVICE_ERROR' as const;
  readonly httpStatus = 502 as const;
}

export class InternalError extends TaggedError('InternalError')<{
  message: string;
  cause?: unknown;
}> {
  readonly code = 'INTERNAL_ERROR' as const;
  readonly httpStatus = 500 as const;
}

export type AppError =
  | ValidationError
  | UnauthorizedError
  | ForbiddenError
  | NotFoundError
  | ConflictError
  | RateLimitedError
  | DatabaseError
  | ExternalServiceError
  | InternalError;

export function isAppError(value: unknown): value is AppError {
  return (
    value instanceof ValidationError ||
    value instanceof UnauthorizedError ||
    value instanceof ForbiddenError ||
    value instanceof NotFoundError ||
    value instanceof ConflictError ||
    value instanceof RateLimitedError ||
    value instanceof DatabaseError ||
    value instanceof ExternalServiceError ||
    value instanceof InternalError
  );
}

export function httpStatusOf(error: unknown): number {
  if (isAppError(error)) {
    return error.httpStatus;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof error.statusCode === 'number'
  ) {
    return error.statusCode;
  }
  return 500;
}

const PG_ERROR_CODE = /^[0-9A-Z]{5}$/;

function stringField(source: object, key: string): string | undefined {
  const value: unknown = Reflect.get(source, key);
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Drizzle's wrapper puts the SQL and every bound value in its message. */
function isQueryError(error: Error): boolean {
  return 'query' in error && 'params' in error;
}

/** Keeps where it failed, drops the first line(s), which repeat the message. */
function stackFrames(error: Error): string | undefined {
  const frames = error.stack
    ?.split('\n')
    .filter((line) => /^\s+at /.test(line))
    .join('\n');
  return frames || undefined;
}

/**
 * Database errors carry user data (bound values, "invalid input: <value>"), so
 * only the Postgres code and object names are kept: enough to debug, safe to log.
 */
function serializeDatabaseCause(error: Error): SerializedCause | undefined {
  const root =
    isQueryError(error) && error.cause instanceof Error ? error.cause : error;
  const code = stringField(root, 'code');
  const stack = stackFrames(error);

  if (code && PG_ERROR_CODE.test(code) && 'severity' in root) {
    const constraint = stringField(root, 'constraint');
    const table = stringField(root, 'table');
    const column = stringField(root, 'column');
    return {
      type: 'PostgresError',
      message: `Postgres error ${code}`,
      ...(stack ? { stack } : {}),
      db: {
        code,
        ...(constraint ? { constraint } : {}),
        ...(table ? { table } : {}),
        ...(column ? { column } : {}),
      },
    };
  }
  if (!isQueryError(error)) return undefined;
  return {
    type: root === error ? 'QueryError' : root.name,
    // A connection failure (ECONNREFUSED, timeout) has no bound values in it.
    message: root === error ? 'Database query failed' : root.message,
    ...(stack ? { stack } : {}),
  };
}

function serializeCause(cause: unknown): SerializedCause | undefined {
  if (cause === undefined || cause === null) return undefined;
  if (cause instanceof Error) {
    const database = serializeDatabaseCause(cause);
    if (database) return database;
  }
  if (cause instanceof Error) {
    return {
      type: cause.name,
      message: cause.message,
      ...(cause.stack ? { stack: cause.stack } : {}),
    };
  }
  return {
    type: typeof cause,
    message: String(cause),
  };
}

export function toLogPayload(error: unknown): StructuredErrorLog {
  if (isAppError(error)) {
    const context: Record<string, unknown> = {};
    if ('field' in error && error.field !== undefined) {
      context.field = error.field;
    }
    if ('issues' in error && error.issues !== undefined) {
      context.issues = error.issues;
    }
    if ('reason' in error && error.reason !== undefined) {
      context.reason = error.reason;
    }
    if ('resource' in error && error.resource !== undefined) {
      context.resource = error.resource;
    }
    if ('resourceId' in error && error.resourceId !== undefined) {
      context.resource_id = error.resourceId;
    }
    if ('action' in error && error.action !== undefined) {
      context.action = error.action;
    }
    if ('operation' in error && error.operation !== undefined) {
      context.operation = error.operation;
    }
    if ('service' in error && error.service !== undefined) {
      context.service = error.service;
    }
    if ('statusCode' in error && error.statusCode !== undefined) {
      context.upstream_status_code = error.statusCode;
    }
    if ('retryAfterSeconds' in error && error.retryAfterSeconds !== undefined) {
      context.retry_after_seconds = error.retryAfterSeconds;
    }

    const cause = 'cause' in error ? serializeCause(error.cause) : undefined;

    return {
      type: error._tag,
      code: error.code,
      message: error.message,
      http_status: error.httpStatus,
      ...(Object.keys(context).length > 0 ? { context } : {}),
      ...(cause ? { cause } : {}),
    };
  }

  if (error instanceof Error) {
    const cause = serializeCause(error);
    return {
      type: error.name || 'Error',
      code: 'INTERNAL_ERROR',
      message: cause?.message || 'Internal Server Error',
      http_status: httpStatusOf(error),
      cause,
    };
  }

  return {
    type: typeof error,
    code: 'INTERNAL_ERROR',
    message: typeof error === 'string' ? error : 'Unknown error',
    http_status: 500,
  };
}

export const AppErrors = {
  validation: (
    message: string,
    opts?: {
      field?: string;
      issues?: ReadonlyArray<{ path: string; message: string }>;
    },
  ) =>
    new ValidationError({
      message,
      ...(opts?.field !== undefined ? { field: opts.field } : {}),
      ...(opts?.issues !== undefined ? { issues: opts.issues } : {}),
    }),
  unauthorized: (message = 'Unauthorized', reason?: string) =>
    new UnauthorizedError({
      message,
      ...(reason !== undefined ? { reason } : {}),
    }),
  forbidden: (
    message = 'Forbidden',
    opts?: { resource?: string; action?: string },
  ) =>
    new ForbiddenError({
      message,
      ...(opts?.resource !== undefined ? { resource: opts.resource } : {}),
      ...(opts?.action !== undefined ? { action: opts.action } : {}),
    }),
  notFound: (
    resource: string,
    resourceId?: string | number,
    message?: string,
  ) =>
    new NotFoundError({
      resource,
      ...(resourceId !== undefined ? { resourceId } : {}),
      message:
        message ??
        (resourceId !== undefined
          ? `${resource} (${resourceId}) not found`
          : `${resource} not found`),
    }),
  conflict: (message: string, opts?: { resource?: string; field?: string }) =>
    new ConflictError({
      message,
      ...(opts?.resource !== undefined ? { resource: opts.resource } : {}),
      ...(opts?.field !== undefined ? { field: opts.field } : {}),
    }),
  rateLimited: (
    message = 'Too many requests, please try again later',
    opts?: { retryAfterSeconds?: number },
  ) =>
    new RateLimitedError({
      message,
      ...(opts?.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: opts.retryAfterSeconds }
        : {}),
    }),
  database: (message: string, opts?: { operation?: string; cause?: unknown }) =>
    new DatabaseError({
      message,
      ...(opts?.operation !== undefined ? { operation: opts.operation } : {}),
      ...(opts?.cause !== undefined ? { cause: opts.cause } : {}),
    }),
  externalService: (
    service: string,
    message: string,
    opts?: { statusCode?: number; cause?: unknown },
  ) =>
    new ExternalServiceError({
      service,
      message,
      ...(opts?.statusCode !== undefined
        ? { statusCode: opts.statusCode }
        : {}),
      ...(opts?.cause !== undefined ? { cause: opts.cause } : {}),
    }),
  internal: (message = 'Internal Server Error', cause?: unknown) =>
    new InternalError({
      message,
      ...(cause !== undefined ? { cause } : {}),
    }),
};
