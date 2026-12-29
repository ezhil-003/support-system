export interface ApiErrorDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];
  readonly retryAfterSeconds?: number;
  readonly requestId?: string;

  constructor(init: {
    status: number;
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    retryAfterSeconds?: number;
    requestId?: string;
  }) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.details = init.details;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.requestId = init.requestId;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/**
 * Text that is safe to show a person. 5xx and unknown errors never leak the
 * server message (docs/10 §6); 4xx messages are deliberate user-facing strings.
 */
export function userMessage(error: unknown, fallback?: string): string {
  if (!isApiError(error)) {
    return fallback ?? 'Something went wrong. Please try again.';
  }
  if (error.code === 'NETWORK_ERROR') {
    return "Can't reach the server. Check your connection and try again.";
  }
  if (error.code === 'RATE_LIMITED') {
    return error.retryAfterSeconds
      ? `Too many requests. Try again in ${error.retryAfterSeconds} seconds.`
      : 'Too many requests. Please wait a moment and try again.';
  }
  if (error.status >= 500 || error.code === 'UNKNOWN') {
    return fallback ?? 'Something went wrong on our side. Please try again.';
  }
  if (error.code === 'FORBIDDEN') {
    return "You don't have permission to do that.";
  }
  return error.message || fallback || 'Request failed.';
}

/** `details[].path` → `{ field: message }`, first message per field wins. */
export function fieldErrors(error: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!isApiError(error) || !error.details) return result;
  for (const detail of error.details) {
    const key = detail.path.split('.')[0] ?? detail.path;
    if (key && !(key in result)) result[key] = detail.message;
  }
  return result;
}

export function isNotFound(error: unknown): boolean {
  return isApiError(error) && (error.status === 404 || error.status === 403);
}
