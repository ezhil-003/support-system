import { describe, expect, it } from 'vitest';
import { env } from '@/env.js';

describe('support-panel', () => {
  it('validates client env defaults with t3-env', () => {
    expect(env.VITE_API_URL).toBe('http://localhost:4000');
  });
});
