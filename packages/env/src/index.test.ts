import { describe, expect, it } from 'vitest';
import { createServerEnv, rootEnvPath, workspaceRoot } from './index.js';

describe('@support-system/env', () => {
  it('resolves the monorepo root .env path', () => {
    expect(rootEnvPath).toBe(`${workspaceRoot}/.env`);
  });

  it('validates defaults cleanly in test environment', () => {
    const parsed = createServerEnv({ NODE_ENV: 'test' });
    expect(parsed.NODE_ENV).toBe('test');
    expect(parsed.PORT).toBe(4000);
    expect(parsed.BCRYPT_ROUNDS).toBe(4);
    expect(parsed.JWT_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(parsed.AI_ENABLED).toBe(true);
    expect(parsed.KB_WATCH).toBe(false);
    expect(parsed.BLOB_ACCESS).toBe('private');
    expect(parsed.BLOB_READ_WRITE_TOKEN).toBeUndefined();
    expect(parsed.MAX_UPLOAD_BYTES).toBe(5_242_880);
  });

  it('validates Vercel Blob upload configuration', () => {
    const parsed = createServerEnv({
      NODE_ENV: 'test',
      BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_test_token',
      BLOB_ACCESS: 'public',
    });
    expect(parsed.BLOB_READ_WRITE_TOKEN).toBe('vercel_blob_rw_test_token');
    expect(parsed.BLOB_ACCESS).toBe('public');

    expect(() =>
      createServerEnv({ NODE_ENV: 'test', BLOB_ACCESS: 'invalid' }),
    ).toThrow();
  });

  it('parses AI_EXTRA_BODY as a JSON object and rejects anything else', () => {
    const parsed = createServerEnv({
      NODE_ENV: 'test',
      AI_EXTRA_BODY: '{"chat_template_kwargs":{"enable_thinking":false}}',
    });
    expect(parsed.AI_EXTRA_BODY).toEqual({
      chat_template_kwargs: { enable_thinking: false },
    });
    for (const bad of ['not json', '[1]', 'null']) {
      expect(() =>
        createServerEnv({ NODE_ENV: 'test', AI_EXTRA_BODY: bad }),
      ).toThrow();
    }
  });

  it('requires DB_URL and a >=32 char JWT_SECRET outside test', () => {
    expect(() =>
      createServerEnv({
        NODE_ENV: 'development',
      }),
    ).toThrow();

    expect(() =>
      createServerEnv({
        NODE_ENV: 'development',
        DB_URL: 'postgresql://user:pass@localhost:5432/support_system',
        JWT_SECRET: 'too-short',
      }),
    ).toThrow();

    const valid = createServerEnv({
      NODE_ENV: 'development',
      DB_URL: 'postgresql://user:pass@localhost:5432/support_system',
      JWT_SECRET: 'a-very-strong-secret-key-with-more-than-32-chars',
      AI_ENABLED: 'false',
    });
    expect(valid.DB_URL).toBe(
      'postgresql://user:pass@localhost:5432/support_system',
    );
    expect(valid.AI_ENABLED).toBe(false);
    expect(valid.BCRYPT_ROUNDS).toBe(12);
  });
});
