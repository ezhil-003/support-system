import { describe, expect, it } from 'vitest';
import { ApiError, fieldErrors, isNotFound, userMessage } from './errors';

const make = (status: number, code: string, message = 'msg', extra = {}) =>
  new ApiError({ status, code, message, ...extra });

describe('userMessage', () => {
  it('never shows the server message for 5xx', () => {
    expect(
      userMessage(make(500, 'INTERNAL_ERROR', 'SELECT * FROM users')),
    ).not.toContain('SELECT');
  });

  it('describes network failures', () => {
    expect(userMessage(make(0, 'NETWORK_ERROR'))).toMatch(/reach the server/i);
  });

  it('mentions retry seconds for rate limits', () => {
    expect(
      userMessage(make(429, 'RATE_LIMITED', 'x', { retryAfterSeconds: 12 })),
    ).toContain('12 seconds');
  });

  it('passes 4xx messages through', () => {
    expect(
      userMessage(
        make(409, 'CONFLICT', 'An account with this email already exists'),
      ),
    ).toBe('An account with this email already exists');
  });

  it('falls back for non-ApiError values', () => {
    expect(userMessage(new Error('boom'))).toMatch(/went wrong/i);
  });
});

describe('fieldErrors', () => {
  it('maps the first message per top-level field', () => {
    const error = make(400, 'VALIDATION_ERROR', 'v', {
      details: [
        { path: 'email', message: 'Invalid email address' },
        { path: 'email', message: 'second' },
        { path: 'confirmPassword', message: 'Passwords do not match' },
      ],
    });
    expect(fieldErrors(error)).toEqual({
      email: 'Invalid email address',
      confirmPassword: 'Passwords do not match',
    });
  });
});

describe('isNotFound', () => {
  it('treats 403 and 404 the same (no info leak)', () => {
    expect(isNotFound(make(404, 'NOT_FOUND'))).toBe(true);
    expect(isNotFound(make(403, 'FORBIDDEN'))).toBe(true);
    expect(isNotFound(make(500, 'INTERNAL_ERROR'))).toBe(false);
  });
});
