import { describe, expect, it } from 'vitest';
import {
  AppErrors,
  httpStatusOf,
  isAppError,
  result,
  toLogPayload,
} from './index.js';

describe('@support-system/result', () => {
  it('chains ok values with dot notation and produces a 200 response', () => {
    const response = result()
      .ok({ id: 1, name: 'Ada' })
      .map((user) => ({ ...user, role: 'admin' }))
      .toResponse();

    expect(response).toEqual({
      status: 200,
      body: { success: true, data: { id: 1, name: 'Ada', role: 'admin' } },
    });
  });

  it('creates tagged AppErrors and formats them for structured logging', () => {
    const error = result().errors().notFound('ticket', 'tkt_123');

    expect(isAppError(error)).toBe(true);
    expect(error._tag).toBe('NotFoundError');
    expect(httpStatusOf(error)).toBe(404);
    expect(toLogPayload(error)).toEqual({
      type: 'NotFoundError',
      code: 'NOT_FOUND',
      message: 'ticket (tkt_123) not found',
      http_status: 404,
      context: {
        resource: 'ticket',
        resource_id: 'tkt_123',
      },
    });
  });

  it('supports exhaustive tagged error matching via better-result v3', () => {
    const err = AppErrors.validation('Invalid email', { field: 'email' });
    const message = err.match({
      ValidationError: (e) => `field=${e.field}`,
    });
    expect(message).toBe('field=email');
  });

  it('wraps throwing async work in tryAsync', async () => {
    const res = await result().tryAsync(
      async () => {
        throw new Error('boom');
      },
      (cause) =>
        AppErrors.database('Query failed', { operation: 'find', cause }),
    );

    expect(res.isErr()).toBe(true);
    expect(res.httpStatus()).toBe(500);
    expect(res.toLogPayload()?.code).toBe('DATABASE_ERROR');
  });

  it('creates RateLimitedError with 429 status and retry_after_seconds context', () => {
    const error = AppErrors.rateLimited('Slow down', { retryAfterSeconds: 60 });

    expect(isAppError(error)).toBe(true);
    expect(error._tag).toBe('RateLimitedError');
    expect(httpStatusOf(error)).toBe(429);
    expect(toLogPayload(error)).toEqual({
      type: 'RateLimitedError',
      code: 'RATE_LIMITED',
      message: 'Slow down',
      http_status: 429,
      context: {
        retry_after_seconds: 60,
      },
    });
  });
});
