import ky, { isHTTPError, isTimeoutError, type KyResponse } from 'ky';
import { env } from '@/env';
import { getToken } from '@/features/auth/storage';
import { ApiError, type ApiErrorDetail } from './errors';

export type QueryValue = string | number | boolean | null | undefined;

export interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  formData?: FormData;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
  timeout?: number;
  /** Lets the API recognise a retry of the same write. */
  idempotencyKey?: string;
}

export interface ApiResult<T> {
  data: T;
  meta?: { page: number; limit: number; total: number; totalPages: number };
}

const AUTH_PATHS = new Set(['/auth/login', '/auth/register']);

let onUnauthorized: (() => void) | null = null;

/** Wired once in router.tsx: clear cache and go to /login. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

/**
 * One ky instance for the whole app. `throwHttpErrors` stays on so every
 * non-2xx lands in `toApiError`; retries are off because TanStack Query owns
 * retry policy (never retry a 4xx).
 */
const http = ky.create({
  prefix: `${env.VITE_API_URL.replace(/\/+$/, '')}/api`,
  timeout: 30_000,
  retry: 0,
  hooks: {
    beforeRequest: [
      ({ request }) => {
        const token = getToken();
        if (token) request.headers.set('authorization', `Bearer ${token}`);
      },
    ],
  },
});

function cleanQuery(
  query?: Record<string, QueryValue>,
): Record<string, string | number | boolean> | undefined {
  if (!query) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    out[key] = value;
  }
  return out;
}

function parseRetryAfter(response: KyResponse): number | undefined {
  const raw = response.headers.get('retry-after');
  const seconds = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

interface ErrorBody {
  error?: { code?: string; message?: string; details?: ApiErrorDetail[] };
}

function toApiError(response: KyResponse, data: unknown): ApiError {
  const requestId = response.headers.get('x-request-id') ?? undefined;
  const body = (
    typeof data === 'object' && data !== null ? data : null
  ) as ErrorBody | null;
  if (body?.error?.code) {
    return new ApiError({
      status: response.status,
      code: body.error.code,
      message: body.error.message ?? 'Request failed',
      details: body.error.details,
      retryAfterSeconds: parseRetryAfter(response),
      requestId,
    });
  }
  return new ApiError({
    status: response.status,
    code: 'UNKNOWN',
    message: 'Unexpected response from the server',
    requestId,
  });
}

/** Everything ky can throw becomes an ApiError (aborts pass through untouched). */
function normalizeError(error: unknown, signal?: AbortSignal): unknown {
  if (signal?.aborted) return error;
  if (isHTTPError(error)) {
    return toApiError(error.response, error.data);
  }
  if (error instanceof ApiError) return error;
  if (isTimeoutError(error) || error instanceof Error) {
    return new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Network request failed',
    });
  }
  return error;
}

function handleUnauthorized(path: string, error: unknown): void {
  if (
    error instanceof ApiError &&
    error.status === 401 &&
    !AUTH_PATHS.has(path)
  ) {
    onUnauthorized?.();
  }
}

export async function api<T>(
  path: string,
  init: ApiRequest = {},
): Promise<ApiResult<T>> {
  let response: KyResponse;
  try {
    response = await http(path.replace(/^\/+/, ''), {
      method: init.method ?? 'GET',
      searchParams: cleanQuery(init.query),
      ...(init.formData
        ? { body: init.formData }
        : init.body !== undefined
          ? { json: init.body }
          : {}),
      signal: init.signal,
      ...(init.idempotencyKey
        ? { headers: { 'idempotency-key': init.idempotencyKey } }
        : {}),
      ...(init.timeout !== undefined ? { timeout: init.timeout } : {}),
    });
  } catch (cause) {
    const error = normalizeError(cause, init.signal);
    handleUnauthorized(path, error);
    throw error;
  }

  if (response.status === 204) return { data: undefined as T };

  try {
    const json = (await response.json()) as {
      data: T;
      meta?: ApiResult<T>['meta'];
    };
    return { data: json.data, meta: json.meta };
  } catch {
    throw new ApiError({
      status: response.status,
      code: 'UNKNOWN',
      message: 'Unexpected response from the server',
    });
  }
}

export interface StreamRequest {
  body: unknown;
  timeout: number;
  /** Called for each step the server reports while it works. */
  onStage?: (stage: string) => void;
}

interface StreamError {
  code?: string;
  message?: string;
  retryAfterSeconds?: number;
}

const STREAM_ERROR_STATUS: Record<string, number> = {
  RATE_LIMITED: 429,
  EXTERNAL_SERVICE_ERROR: 502,
};

/** One `event:` and `data:` block of a server-sent event stream. */
function parseEvent(block: string) {
  const event = /^event: (.*)$/m.exec(block)?.[1];
  const data = /^data: (.*)$/m.exec(block)?.[1];
  return event && data ? { event, data: JSON.parse(data) as unknown } : null;
}

/** Reads progress events until the `result` or `error` one. */
export async function readProgress<T>(
  body: ReadableStream<Uint8Array>,
  onStage?: (stage: string) => void,
): Promise<T> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    // `stream` keeps a character split across two chunks in one piece.
    buffer += value ? decoder.decode(value, { stream: true }) : '';
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';
    for (const block of blocks) {
      const parsed = parseEvent(block);
      if (parsed?.event === 'stage') {
        onStage?.((parsed.data as { stage: string }).stage);
      } else if (parsed?.event === 'result') {
        // Read to the end: cancelling shows the request as failed.
        while (!(await reader.read()).done);
        return parsed.data as T;
      } else if (parsed?.event === 'error') {
        const error = parsed.data as StreamError;
        const code = error.code ?? 'UNKNOWN';
        throw new ApiError({
          status: STREAM_ERROR_STATUS[code] ?? 500,
          code,
          message: error.message ?? 'Request failed',
          retryAfterSeconds: error.retryAfterSeconds,
        });
      }
    }
    if (done) {
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'The connection closed before an answer arrived',
      });
    }
  }
}

/** A POST whose progress is reported while the server works on it. */
export async function apiStream<T>(
  path: string,
  init: StreamRequest,
): Promise<T> {
  // ky's own timeout stops at the headers; this one covers the whole stream.
  const signal = AbortSignal.timeout(init.timeout);
  try {
    const response = await http.post(path.replace(/^\/+/, ''), {
      json: init.body,
      headers: { accept: 'text/event-stream' },
      timeout: false,
      signal,
    });
    if (!response.body) throw new Error('No response body');
    return await readProgress<T>(response.body, init.onStage);
  } catch (cause) {
    // An abort here is only ever the timeout, which is a network failure.
    const error = normalizeError(cause);
    handleUnauthorized(path, error);
    throw error;
  }
}

/** Fetch with the Bearer header, then hand the blob to the browser as a download. */
export async function downloadFile(
  path: string,
  fallbackName: string,
): Promise<void> {
  let blob: Blob;
  try {
    blob = await http.get(path.replace(/^\/+/, '')).blob();
  } catch (cause) {
    const error = normalizeError(cause);
    handleUnauthorized(path, error);
    throw error;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fallbackName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
