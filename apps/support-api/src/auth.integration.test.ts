import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sessions, users } from '@support-system/db';
import { createApp } from '@/app.js';
import config from '@/config/environment.js';
import { startServer, type RunningServer } from '@/server.js';
import database from '@/utils/db.js';

const integrationDbUrl =
  config.testDatabaseUrl ??
  (process.env.RUN_DB_INTEGRATION === 'true' ? config.databaseUrl : undefined);

describe.skipIf(!integrationDbUrl)(
  'auth integration (DB-backed sessions, idempotency, race conditions)',
  () => {
    let running: RunningServer | undefined;
    let dbReady = false;
    const createdEmails: string[] = [];

    beforeAll(async () => {
      if (!integrationDbUrl) {
        return;
      }

      const app = createApp({
        port: 0,
        host: '127.0.0.1',
        rateLimit: { globalMax: 1000, authMax: 1000 },
      });

      running = await startServer({
        expressApp: app,
        port: 0,
        host: '127.0.0.1',
        databaseUrl: integrationDbUrl,
        registerProcessHandlers: false,
        exitOnShutdown: false,
      });
      dbReady = true;
    }, 15_000);

    afterAll(async () => {
      if (dbReady && createdEmails.length > 0) {
        for (const email of createdEmails) {
          await database.query(
            async (client) =>
              client.delete(users).where(eq(users.email, email)),
            'test.cleanup.user',
          );
        }
      }
      if (running) {
        await running.shutdown('test', 0);
      }
    });

    it('handles register, idempotent replay, concurrent duplicate race, login, profile, and server-side logout', async () => {
      if (!dbReady || !running) {
        return;
      }

      const baseUrl = `http://127.0.0.1:${running.port}/api`;
      const uniqueEmail = `auth-test-${randomUUID()}@example.com`;
      createdEmails.push(uniqueEmail);

      const idempotencyKey = `reg-${randomUUID()}`;
      const registerPayload = {
        name: 'Alex Test',
        email: uniqueEmail.toUpperCase(),
        password: 'Password123',
        confirmPassword: 'Password123',
      };

      // 1. Register rejects role escalation with 400
      const badRoleRes = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...registerPayload, role: 'agent' }),
      });
      expect(badRoleRes.status).toBe(400);

      // 2. Register succeeds with 201 and stores Idempotency-Key
      const firstReg = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify(registerPayload),
      });
      expect(firstReg.status).toBe(201);
      const firstBody = (await firstReg.json()) as {
        success: true;
        data: { user: { id: string; email: string; role: string } };
      };
      expect(firstBody.data.user.email).toBe(uniqueEmail);
      expect(firstBody.data.user.role).toBe('customer');
      expect(JSON.stringify(firstBody)).not.toContain('passwordHash');

      // 3. Same Idempotency-Key + same payload replays 201 without duplicating user
      const replayReg = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify(registerPayload),
      });
      expect(replayReg.status).toBe(201);
      expect(replayReg.headers.get('idempotency-replayed')).toBe('true');
      expect(await replayReg.json()).toEqual(firstBody);

      // 4. Same Idempotency-Key + different payload returns 409 CONFLICT
      const mismatchReg = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({ ...registerPayload, name: 'Different Name' }),
      });
      expect(mismatchReg.status).toBe(409);

      // 5. Concurrent duplicate registrations for a fresh email: exactly one 201 and one 409
      const raceEmail = `race-${randomUUID()}@example.com`;
      createdEmails.push(raceEmail);
      const [raceA, raceB] = await Promise.all([
        fetch(`${baseUrl}/auth/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: 'Race One',
            email: raceEmail,
            password: 'Password123',
            confirmPassword: 'Password123',
          }),
        }),
        fetch(`${baseUrl}/auth/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: 'Race Two',
            email: raceEmail.toUpperCase(),
            password: 'Password123',
            confirmPassword: 'Password123',
          }),
        }),
      ]);
      expect([raceA.status, raceB.status].sort()).toEqual([201, 409]);

      // 6. Unknown email vs wrong password return identical 401 payload
      const unknownLogin = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: `missing-${randomUUID()}@example.com`,
          password: 'Password123',
        }),
      });
      const wrongPassLogin = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: uniqueEmail,
          password: 'WrongPassword1',
        }),
      });
      expect(unknownLogin.status).toBe(401);
      expect(wrongPassLogin.status).toBe(401);
      expect(await unknownLogin.json()).toEqual(await wrongPassLogin.json());

      // 7. Valid login returns Bearer token and creates active DB session
      const loginRes = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: uniqueEmail,
          password: 'Password123',
        }),
      });
      expect(loginRes.status).toBe(200);
      const loginBody = (await loginRes.json()) as {
        success: true;
        data: {
          token: string;
          tokenType: string;
          expiresIn: number;
          user: { id: string; email: string; role: string };
        };
      };
      expect(loginBody.data.tokenType).toBe('Bearer');
      expect(loginBody.data.expiresIn).toBeGreaterThan(0);

      // 8. Profile works with valid Bearer token
      const profileRes = await fetch(`${baseUrl}/auth/profile`, {
        headers: { authorization: `Bearer ${loginBody.data.token}` },
      });
      expect(profileRes.status).toBe(200);
      const profileBody = (await profileRes.json()) as {
        success: true;
        data: { user: { id: string; email: string } };
      };
      expect(profileBody.data.user.id).toBe(loginBody.data.user.id);

      // 9. Logout revokes DB session and immediately invalidates token
      const logoutRes = await fetch(`${baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { authorization: `Bearer ${loginBody.data.token}` },
      });
      expect(logoutRes.status).toBe(200);

      const afterLogoutProfile = await fetch(`${baseUrl}/auth/profile`, {
        headers: { authorization: `Bearer ${loginBody.data.token}` },
      });
      expect(afterLogoutProfile.status).toBe(401);

      // Confirm session row has revokedAt set
      const dbSessions = await database.query(
        async (client) =>
          client
            .select({ revokedAt: sessions.revokedAt })
            .from(sessions)
            .where(eq(sessions.userId, loginBody.data.user.id)),
        'test.verify.session_revoked',
      );
      expect(dbSessions.isOk()).toBe(true);
      if (dbSessions.isOk()) {
        expect(dbSessions.value[0]?.revokedAt).toBeInstanceOf(Date);
      }
    });
  },
);
