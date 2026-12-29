import { describe, expect, it } from 'vitest';
import { formatBytes, formatRelative, initials, shortId } from './format';

describe('format', () => {
  it('shortens ids to #first8', () => {
    expect(shortId('a1b2c3d4-0000-0000-0000-000000000000')).toBe('#a1b2c3d4');
  });

  it('formats byte sizes', () => {
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('builds initials from first and last word', () => {
    expect(initials('Alex Agent')).toBe('AA');
    expect(initials('  sam ')).toBe('S');
  });

  it('formats relative times', () => {
    const now = Date.parse('2026-12-29T12:00:00Z');
    expect(formatRelative('2026-12-29T11:59:50Z', now)).toBe('just now');
    expect(formatRelative('2026-12-29T10:00:00Z', now)).toBe('2 hours ago');
    expect(formatRelative('2026-12-27T12:00:00Z', now)).toBe('2 days ago');
  });
});
