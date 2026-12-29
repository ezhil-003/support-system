import express from 'express';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  idParamSchema,
  paginationQuerySchema,
  publicUserSchema,
} from '@support-system/contracts';
import { authorize } from '@/middlewares/authorize.js';
import errorHandler from '@/middlewares/errorHandler.js';
import { validate, validated } from '@/middlewares/validate.js';
import { startServer } from '@/server.js';
import {
  constantTimeHashEquals,
  hashSessionSecret,
  parseDurationToSeconds,
  signSessionToken,
  verifySessionToken,
} from '@/utils/jwt.js';
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from '@/utils/password.js';
import { sendValidated } from '@/utils/response.js';

describe('auth security primitives, validation & RBAC middleware', () => {
  it('hashes and verifies passwords with bcryptjs and timing-safe dummy compare', async () => {
    const hash = await hashPassword('Secret123');
    expect(hash.startsWith('$2')).toBe(true);
    expect(await verifyPassword('Secret123', hash)).toBe(true);
    expect(await verifyPassword('Wrong123', hash)).toBe(false);
    expect(await verifyDummyPassword('Anything1')).toBe(false);
  });

  it('signs and verifies HS256 session JWTs with bound session secret hashes', () => {
    const userId = randomUUID();
    const sessionId = randomUUID();

    const signed = signSessionToken({
      userId,
      role: 'agent',
      sessionId,
      expiresIn: '2h',
    });

    expect(signed.expiresInSeconds).toBe(7200);
    expect(signed.tokenHash).toBe(hashSessionSecret(signed.tokenSecret));
    expect(
      constantTimeHashEquals(
        signed.tokenHash,
        hashSessionSecret(signed.tokenSecret),
      ),
    ).toBe(true);
    expect(
      constantTimeHashEquals(signed.tokenHash, hashSessionSecret('wrong')),
    ).toBe(false);

    const verified = verifySessionToken(signed.token);
    expect(verified.isOk()).toBe(true);
    if (verified.isOk()) {
      expect(verified.value.sub).toBe(userId);
      expect(verified.value.role).toBe('agent');
      expect(verified.value.sid).toBe(sessionId);
      expect(verified.value.jti).toBe(signed.tokenSecret);
    }

    const tampered = verifySessionToken(`${signed.token}x`);
    expect(tampered.isErr()).toBe(true);

    expect(parseDurationToSeconds('15m')).toBe(900);
    expect(parseDurationToSeconds('1d')).toBe(86_400);
    expect(parseDurationToSeconds('120')).toBe(120);
  });

  it('validates headers, params, query, body, outgoing responses, and enforces RBAC', async () => {
    const testApp = express();
    testApp.use(express.json());

    const labelSchema = z.strictObject({ label: z.string().trim().min(2) });
    testApp.post(
      '/test/:id',
      validate({
        headers: z.object({ 'x-client-version': z.string().min(1) }).loose(),
        params: idParamSchema,
        query: paginationQuerySchema,
        body: labelSchema,
      }),
      (req, res) => {
        // A schema this route never checked is refused, not trusted.
        expect(() => validated(req, z.object({ id: z.string() }))).toThrow();
        sendValidated(
          res,
          200,
          z.strictObject({
            id: z.string(),
            page: z.number(),
            label: z.string(),
          }),
          {
            id: validated(req, idParamSchema).id,
            page: validated(req, paginationQuerySchema).page,
            label: validated(req, labelSchema).label,
          },
        );
      },
    );

    // Outgoing response validator blocks accidental field leaks like passwordHash
    testApp.get('/test/leak', (_req, res) => {
      sendValidated(res, 200, z.strictObject({ user: publicUserSchema }), {
        user: {
          id: randomUUID(),
          name: 'Ada',
          email: 'ada@example.com',
          role: 'customer',
          createdAt: new Date().toISOString(),
          passwordHash: '$2a$12$shouldneverleak',
        } as never,
      });
    });

    // RBAC authorize middleware test route
    testApp.get(
      '/test/agent-only',
      (req, _res, next) => {
        const role = req.headers['x-test-role'];
        if (role === 'customer' || role === 'agent') {
          req.user = {
            id: randomUUID(),
            name: 'Test User',
            email: 'test@example.com',
            role,
            createdAt: new Date(),
            sessionId: randomUUID(),
          };
        }
        next();
      },
      authorize('agent'),
      (_req, res) => {
        res.status(200).json({ success: true, data: { allowed: true } });
      },
    );

    testApp.use(errorHandler);

    const running = await startServer({
      expressApp: testApp,
      port: 0,
      host: '127.0.0.1',
      databaseUrl: undefined,
      registerProcessHandlers: false,
      exitOnShutdown: false,
    });

    try {
      const validId = randomUUID();
      const okRes = await fetch(
        `http://127.0.0.1:${running.port}/test/${validId}?page=3&limit=20`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-client-version': '1.0.0',
          },
          body: JSON.stringify({ label: '  hello  ' }),
        },
      );
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toEqual({
        success: true,
        data: { id: validId, page: 3, label: 'hello' },
      });

      // Invalid header + params + query + extra body key all reported together
      const badRes = await fetch(
        `http://127.0.0.1:${running.port}/test/not-a-uuid?page=0&limit=999`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ label: 'a', extra: true }),
        },
      );
      expect(badRes.status).toBe(400);
      const badBody = (await badRes.json()) as {
        error: { code: string; details: Array<{ path: string }> };
      };
      expect(badBody.error.code).toBe('VALIDATION_ERROR');
      const paths = badBody.error.details.map((d) => d.path);
      expect(paths).toContain('headers.x-client-version');
      expect(paths).toContain('params.id');
      expect(paths).toContain('query.page');
      expect(paths).toContain('query.limit');

      // Leaked passwordHash is blocked by outgoing response validator & masked as 500
      const leakRes = await fetch(`http://127.0.0.1:${running.port}/test/leak`);
      expect(leakRes.status).toBe(500);
      const leakText = await leakRes.text();
      expect(leakText).not.toContain('shouldneverleak');
      expect(leakText).not.toContain('passwordHash');

      // RBAC middleware: unauthenticated -> 401, customer -> 403, agent -> 200
      const noUser = await fetch(
        `http://127.0.0.1:${running.port}/test/agent-only`,
      );
      expect(noUser.status).toBe(401);

      const asCustomer = await fetch(
        `http://127.0.0.1:${running.port}/test/agent-only`,
        { headers: { 'x-test-role': 'customer' } },
      );
      expect(asCustomer.status).toBe(403);

      const asAgent = await fetch(
        `http://127.0.0.1:${running.port}/test/agent-only`,
        { headers: { 'x-test-role': 'agent' } },
      );
      expect(asAgent.status).toBe(200);
    } finally {
      await running.shutdown('test', 0);
    }
  });
});
