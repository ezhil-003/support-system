import { describe, expect, it } from 'vitest';
import { safeRedirect } from './redirect';

describe('safeRedirect', () => {
  it('accepts same-origin paths with query strings', () => {
    expect(safeRedirect('/customer/tickets/1?x=1')).toBe(
      '/customer/tickets/1?x=1',
    );
  });

  it.each([
    '//evil.com',
    'https://evil.com',
    '/\\evil.com',
    'customer',
    '',
    undefined,
    42,
  ])('rejects %s', (value) => {
    expect(safeRedirect(value)).toBeUndefined();
  });
});
