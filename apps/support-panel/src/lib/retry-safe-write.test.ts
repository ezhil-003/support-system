import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api/errors';
import { RetrySafeWrite } from './retry-safe-write';

const failure = (status: number) =>
  new ApiError({ status, code: 'X', message: 'x' });

describe('RetrySafeWrite', () => {
  async function keysFor(
    steps: Array<{ content: unknown; error?: unknown }>,
  ): Promise<string[]> {
    const write = new RetrySafeWrite();
    const keys: string[] = [];
    for (const { content, error } of steps) {
      await write
        .run(content, async ({ key }) => {
          keys.push(key);
          if (error) throw error;
        })
        .catch(() => undefined);
    }
    return keys;
  }

  it.each([failure(0), failure(503), new TypeError('boom')])(
    'reuses the key while the outcome is unknown (%s)',
    async (error) => {
      const [first, second] = await keysFor([
        { content: { a: 1 }, error },
        { content: { a: 1 } },
      ]);
      expect(second).toBe(first);
      expect(first).toMatch(/^[0-9a-f]{32}$/);
    },
  );

  it('uses a new key for changed content, after success and after a refusal', async () => {
    const keys = await keysFor([
      { content: 'a', error: failure(0) },
      { content: 'b' },
      { content: 'b', error: failure(409) },
      { content: 'b' },
    ]);
    expect(new Set(keys).size).toBe(4);
  });

  it('keeps finished work for the retry', async () => {
    const write = new RetrySafeWrite<string>();
    let uploads = 0;
    const send = (fail: boolean) =>
      write.run('same', async (attempt) => {
        attempt.state ??= `upload-${++uploads}`;
        if (fail) throw failure(0);
        return attempt.state;
      });
    await expect(send(true)).rejects.toThrow();
    await expect(send(false)).resolves.toBe('upload-1');
  });
});
