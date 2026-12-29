import { describe, expect, it } from 'vitest';
import { createApp } from '@/app.js';
import { env } from '@/config/environment.js';
import { describeListenError, startServer } from '@/server.js';

describe('support-api', () => {
  it('validates server env defaults with @support-system/env', () => {
    expect(env.PORT).toBe(4000);
    expect(env.SERVICE_NAME).toBe('support-api');
    expect(['info', 'error']).toContain(env.LOG_LEVEL);
  });

  it('configures Express app settings cleanly', () => {
    const app = createApp({ port: 4123, host: '127.0.0.1' });
    expect(app.get('port')).toBe(4123);
    expect(app.get('host')).toBe('127.0.0.1');
    expect(app.get('x-powered-by')).toBe(false);
    expect(app.get('shuttingDown')).toBe(false);
  });

  it('describes listen errors with actionable messages', () => {
    const eacces = Object.assign(new Error('permission denied'), {
      syscall: 'listen',
      code: 'EACCES',
    });
    expect(describeListenError(eacces, 80)).toEqual({
      code: 'EACCES',
      message: 'Port 80 requires elevated privileges',
      fatal: true,
    });

    const eaddrinuse = Object.assign(new Error('in use'), {
      syscall: 'listen',
      code: 'EADDRINUSE',
    });
    expect(describeListenError(eaddrinuse, 4000)).toEqual({
      code: 'EADDRINUSE',
      message: 'Port 4000 is already in use',
      fatal: true,
    });
  });

  it('bootstraps HTTP server, serves /api/health, 404, malformed JSON, and drain', async () => {
    const app = createApp({
      port: 0,
      host: '127.0.0.1',
      rateLimit: { authMax: 2, authWindowMs: 60_000 },
    });
    const running = await startServer({
      expressApp: app,
      port: 0,
      host: '127.0.0.1',
      databaseUrl: undefined,
      registerProcessHandlers: false,
      exitOnShutdown: false,
    });

    try {
      expect(running.port).toBeGreaterThan(0);

      const healthRes = await fetch(
        `http://127.0.0.1:${running.port}/api/health`,
      );
      expect(healthRes.status).toBe(200);
      const healthBody = (await healthRes.json()) as {
        status: string;
        database: { status: string };
      };
      expect(healthBody.status).toBe('OK');
      expect(healthBody.database.status).toBe('unconfigured');

      const notFoundRes = await fetch(
        `http://127.0.0.1:${running.port}/api/does-not-exist`,
      );
      expect(notFoundRes.status).toBe(404);
      const notFoundBody = (await notFoundRes.json()) as {
        success: boolean;
        error: { code: string };
      };
      expect(notFoundBody.success).toBe(false);
      expect(notFoundBody.error.code).toBe('NOT_FOUND');

      // Malformed JSON maps to 400 VALIDATION_ERROR without stack trace
      const badJsonRes = await fetch(
        `http://127.0.0.1:${running.port}/api/auth/login`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{"email":',
        },
      );
      expect(badJsonRes.status).toBe(400);
      const badJsonBody = (await badJsonRes.json()) as {
        success: boolean;
        error: { code: string; message: string; stack?: string };
      };
      expect(badJsonBody.success).toBe(false);
      expect(badJsonBody.error.code).toBe('VALIDATION_ERROR');
      expect(badJsonBody.error.stack).toBeUndefined();

      // Missing Content-Type header and invalid body return structured validation details
      const invalidHeaderRes = await fetch(
        `http://127.0.0.1:${running.port}/api/auth/register`,
        {
          method: 'POST',
          headers: { 'content-type': 'text/plain' },
          body: 'hello',
        },
      );
      expect(invalidHeaderRes.status).toBe(400);
      const invalidHeaderBody = (await invalidHeaderRes.json()) as {
        success: boolean;
        error: {
          code: string;
          details?: Array<{ path: string; message: string }>;
        };
      };
      expect(invalidHeaderBody.error.code).toBe('VALIDATION_ERROR');
      expect(
        invalidHeaderBody.error.details?.some(
          (issue) => issue.path === 'headers.content-type',
        ),
      ).toBe(true);

      // Rate limiter responds with 429 RATE_LIMITED JSON envelope + Retry-After header
      await fetch(`http://127.0.0.1:${running.port}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'bad', password: '' }),
      });
      const rateLimitedRes = await fetch(
        `http://127.0.0.1:${running.port}/api/auth/login`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'bad', password: '' }),
        },
      );
      expect(rateLimitedRes.status).toBe(429);
      expect(rateLimitedRes.headers.get('retry-after')).toBeTruthy();
      // Without this a browser reports a network error instead of the 429.
      expect(
        rateLimitedRes.headers.get('access-control-allow-origin'),
      ).toBeTruthy();
      const rateLimitedBody = (await rateLimitedRes.json()) as {
        success: boolean;
        error: { code: string };
      };
      expect(rateLimitedBody.success).toBe(false);
      expect(rateLimitedBody.error.code).toBe('RATE_LIMITED');

      // Duplicate port bind fails with EADDRINUSE
      await expect(
        startServer({
          expressApp: createApp({ port: running.port, host: '127.0.0.1' }),
          port: running.port,
          host: '127.0.0.1',
          databaseUrl: undefined,
          registerProcessHandlers: false,
          exitOnShutdown: false,
        }),
      ).rejects.toThrow(`Port ${running.port} is already in use`);

      // Shutdown drain mode returns 503
      app.set('shuttingDown', true);
      const drainRes = await fetch(
        `http://127.0.0.1:${running.port}/api/health`,
      );
      expect(drainRes.status).toBe(503);
    } finally {
      await running.shutdown('SIGTERM', 0);
    }

    expect(running.server.listening).toBe(false);
  });
});
