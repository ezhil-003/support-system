import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray, tickets, users } from '@support-system/db';
import { createApp } from '@/app.js';
import config from '@/config/environment.js';
import { startServer, type RunningServer } from '@/server.js';
import database from '@/utils/db.js';
import { hashPassword } from '@/utils/password.js';
import {
  InMemoryBlobStorage,
  resetBlobStorage,
  setBlobStorage,
} from '@/utils/storage.js';

const integrationDbUrl =
  config.testDatabaseUrl ??
  (process.env.RUN_DB_INTEGRATION === 'true' ? config.databaseUrl : undefined);

describe.skipIf(!integrationDbUrl)(
  'tickets, messages, attachments, stats & agents integration',
  () => {
    let running: RunningServer | undefined;
    let dbReady = false;
    const blobStorage = new InMemoryBlobStorage('private');
    const createdUserIds: string[] = [];
    const createdTicketIds: string[] = [];

    beforeAll(async () => {
      if (!integrationDbUrl) {
        return;
      }

      blobStorage.clear();
      setBlobStorage(blobStorage);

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
      if (dbReady) {
        if (createdTicketIds.length > 0) {
          await database.query(
            async (client) =>
              client
                .delete(tickets)
                .where(inArray(tickets.id, createdTicketIds)),
            'test.cleanup.tickets',
          );
        }
        if (createdUserIds.length > 0) {
          await database.query(
            async (client) =>
              client.delete(users).where(inArray(users.id, createdUserIds)),
            'test.cleanup.users',
          );
        }
      }
      if (running) {
        await running.shutdown('test', 0);
      }
      blobStorage.clear();
      resetBlobStorage();
    });

    async function createAndLoginUser(
      role: 'customer' | 'agent',
      name: string,
    ) {
      const email = `tkt-${role}-${randomUUID()}@example.com`;
      const password = 'Password123';
      const passwordHash = await hashPassword(password);

      const inserted = await database.query(
        async (client) =>
          client
            .insert(users)
            .values({ name, email, passwordHash, role })
            .returning({ id: users.id, email: users.email }),
        'test.create_user',
      );
      if (inserted.isErr() || !inserted.value[0]) {
        throw new Error('Failed to create test user');
      }

      const userId = inserted.value[0].id;
      createdUserIds.push(userId);

      const loginRes = await fetch(
        `http://127.0.0.1:${running!.port}/api/auth/login`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email, password }),
        },
      );
      expect(loginRes.status).toBe(200);
      const loginBody = (await loginRes.json()) as {
        data: { token: string };
      };
      return { id: userId, email, token: loginBody.data.token };
    }

    it('enforces full ticket lifecycle, ownership isolation, internal notes, attachments, stats, search, and agents', async () => {
      if (!dbReady || !running) {
        return;
      }

      const baseUrl = `http://127.0.0.1:${running.port}/api`;
      const customerA = await createAndLoginUser('customer', 'Customer Alpha');
      const customerB = await createAndLoginUser('customer', 'Customer Beta');
      const agent = await createAndLoginUser('agent', 'Agent One');

      const authHeaders = (token: string, extra?: Record<string, string>) => ({
        authorization: `Bearer ${token}`,
        ...extra,
      });

      // 1. Agents cannot create tickets (403); customers cannot list agents or stats (403)
      const agentCreate = await fetch(`${baseUrl}/tickets`, {
        method: 'POST',
        headers: authHeaders(agent.token, {
          'content-type': 'application/json',
        }),
        body: JSON.stringify({
          subject: 'Agent trying to create',
          description:
            'Agents should not be allowed to raise customer tickets.',
        }),
      });
      expect(agentCreate.status).toBe(403);

      expect(
        (
          await fetch(`${baseUrl}/tickets/stats`, {
            headers: authHeaders(customerA.token),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(`${baseUrl}/agents`, {
            headers: authHeaders(customerA.token),
          })
        ).status,
      ).toBe(403);

      // 2. Customer A creates a ticket with Idempotency-Key + multipart attachment
      const createKey = `create-${randomUUID()}`;
      const form = new FormData();
      form.append('subject', '100% billing mismatch on March invoice');
      form.append(
        'description',
        'I was billed twice for my subscription; attaching the plain text receipt.',
      );
      form.append('category', 'billing');
      form.append('priority', 'urgent');
      form.append(
        'attachment',
        new Blob(['March receipt: $49 x 2'], { type: 'text/plain' }),
        'march-receipt.txt',
      );

      const createdRes = await fetch(`${baseUrl}/tickets`, {
        method: 'POST',
        headers: authHeaders(customerA.token, { 'idempotency-key': createKey }),
        body: form,
      });
      expect(createdRes.status).toBe(201);
      const createdBody = (await createdRes.json()) as {
        success: true;
        data: {
          ticket: {
            id: string;
            status: string;
            attachments: Array<{ id: string; originalName: string }>;
            aiAnalysis?: unknown;
          };
        };
      };
      const ticketId = createdBody.data.ticket.id;
      createdTicketIds.push(ticketId);
      expect(createdBody.data.ticket.status).toBe('new');
      expect(createdBody.data.ticket.attachments).toHaveLength(1);
      expect(createdBody.data.ticket.aiAnalysis).toBeUndefined();
      const attachmentId = createdBody.data.ticket.attachments[0]!.id;

      // 3. Ownership isolation: Customer B gets 404 on GET/PUT/DELETE/messages/attachment
      expect(
        (
          await fetch(`${baseUrl}/tickets/${ticketId}`, {
            headers: authHeaders(customerB.token),
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await fetch(`${baseUrl}/tickets/${ticketId}`, {
            method: 'PUT',
            headers: authHeaders(customerB.token, {
              'content-type': 'application/json',
            }),
            body: JSON.stringify({ subject: 'Hijack attempt' }),
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await fetch(`${baseUrl}/tickets/${ticketId}`, {
            method: 'DELETE',
            headers: authHeaders(customerB.token),
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await fetch(`${baseUrl}/tickets/${ticketId}/messages`, {
            method: 'POST',
            headers: authHeaders(customerB.token, {
              'content-type': 'application/json',
            }),
            body: JSON.stringify({ message: 'Sneaky reply' }),
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await fetch(
            `${baseUrl}/tickets/${ticketId}/attachments/${attachmentId}`,
            { headers: authHeaders(customerB.token) },
          )
        ).status,
      ).toBe(404);

      // 4. Customer A & Agent can download attachment with safe headers
      const downloadRes = await fetch(
        `${baseUrl}/tickets/${ticketId}/attachments/${attachmentId}`,
        { headers: authHeaders(customerA.token) },
      );
      expect(downloadRes.status).toBe(200);
      expect(downloadRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(downloadRes.headers.get('cache-control')).toBe(
        'private, no-store',
      );
      expect(downloadRes.headers.get('content-disposition')).toContain(
        'attachment;',
      );
      expect(await downloadRes.text()).toBe('March receipt: $49 x 2');

      // 4b. Direct Vercel Blob client-upload flow (upload-token -> blob put -> JSON create)
      const tokenRes = await fetch(
        `${baseUrl}/tickets/attachments/upload-token`,
        {
          method: 'POST',
          headers: authHeaders(customerA.token, {
            'content-type': 'application/json',
          }),
          body: JSON.stringify({
            filename: 'direct-upload.txt',
            mimeType: 'text/plain',
            sizeBytes: 24,
          }),
        },
      );
      expect(tokenRes.status).toBe(200);
      const tokenBody = (await tokenRes.json()) as {
        data: { pathname: string; access: string; clientToken: string };
      };
      expect(tokenBody.data.pathname).toMatch(
        new RegExp(`^tickets/${customerA.id}/[0-9a-f-]{36}\\.txt$`),
      );
      await blobStorage.put({
        pathname: tokenBody.data.pathname,
        body: Buffer.from('Direct blob bytes: hello'),
        contentType: 'text/plain',
      });

      // Customer B cannot hijack Customer A's uploaded blob pathname
      const hijackRes = await fetch(`${baseUrl}/tickets`, {
        method: 'POST',
        headers: authHeaders(customerB.token, {
          'content-type': 'application/json',
        }),
        body: JSON.stringify({
          subject: 'Trying to steal attachment',
          description: 'Customer B referencing Customer A blob pathname.',
          attachment: {
            pathname: tokenBody.data.pathname,
            originalName: 'direct-upload.txt',
          },
        }),
      });
      expect(hijackRes.status).toBe(400);

      // Customer A attaches their own uploaded blob via JSON
      const directTicketRes = await fetch(`${baseUrl}/tickets`, {
        method: 'POST',
        headers: authHeaders(customerA.token, {
          'content-type': 'application/json',
        }),
        body: JSON.stringify({
          subject: 'Direct Vercel Blob ticket',
          description: 'Created after uploading file directly to Vercel Blob.',
          attachment: {
            pathname: tokenBody.data.pathname,
            originalName: 'direct-upload.txt',
          },
        }),
      });
      expect(directTicketRes.status).toBe(201);
      const directTicketBody = (await directTicketRes.json()) as {
        data: {
          ticket: {
            id: string;
            attachments: Array<{ id: string; sizeBytes: number }>;
          };
        };
      };
      const directTicketId = directTicketBody.data.ticket.id;
      createdTicketIds.push(directTicketId);
      expect(directTicketBody.data.ticket.attachments).toHaveLength(1);
      expect(directTicketBody.data.ticket.attachments[0]!.sizeBytes).toBe(24);

      // Re-attaching the same blob pathname returns 409 and preserves the blob
      const reuseRes = await fetch(`${baseUrl}/tickets`, {
        method: 'POST',
        headers: authHeaders(customerA.token, {
          'content-type': 'application/json',
        }),
        body: JSON.stringify({
          subject: 'Duplicate attachment reference',
          description: 'Attempting to reuse the same blob pathname twice.',
          attachment: {
            pathname: tokenBody.data.pathname,
            originalName: 'direct-upload.txt',
          },
        }),
      });
      expect(reuseRes.status).toBe(409);

      const directDownload = await fetch(
        `${baseUrl}/tickets/${directTicketId}/attachments/${directTicketBody.data.ticket.attachments[0]!.id}`,
        { headers: authHeaders(customerA.token) },
      );
      expect(directDownload.status).toBe(200);
      expect(await directDownload.text()).toBe('Direct blob bytes: hello');

      // Delete direct-upload ticket and confirm its blob is cleaned up
      expect(
        (
          await fetch(`${baseUrl}/tickets/${directTicketId}`, {
            method: 'DELETE',
            headers: authHeaders(customerA.token),
          })
        ).status,
      ).toBe(204);
      const directIdx = createdTicketIds.indexOf(directTicketId);
      if (directIdx !== -1) createdTicketIds.splice(directIdx, 1);
      expect(blobStorage.listPathnames()).not.toContain(
        tokenBody.data.pathname,
      );

      // 5. Customer A edits own 'new' ticket, but cannot touch agent-only keys (403)
      const custForbiddenPut = await fetch(`${baseUrl}/tickets/${ticketId}`, {
        method: 'PUT',
        headers: authHeaders(customerA.token, {
          'content-type': 'application/json',
        }),
        body: JSON.stringify({ status: 'resolved' }),
      });
      expect(custForbiddenPut.status).toBe(403);

      const custEditPut = await fetch(`${baseUrl}/tickets/${ticketId}`, {
        method: 'PUT',
        headers: authHeaders(customerA.token, {
          'content-type': 'application/json',
        }),
        body: JSON.stringify({
          subject: '100% billing mismatch on March invoice (updated)',
        }),
      });
      expect(custEditPut.status).toBe(200);

      // 6. Agent validation rules: assigning to a customer -> 400, setting status 'new' -> 400
      expect(
        (
          await fetch(`${baseUrl}/tickets/${ticketId}`, {
            method: 'PUT',
            headers: authHeaders(agent.token, {
              'content-type': 'application/json',
            }),
            body: JSON.stringify({ assignedAgentId: customerB.id }),
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await fetch(`${baseUrl}/tickets/${ticketId}`, {
            method: 'PUT',
            headers: authHeaders(agent.token, {
              'content-type': 'application/json',
            }),
            body: JSON.stringify({ status: 'new' }),
          })
        ).status,
      ).toBe(400);

      // 7. Assigning a 'new' ticket transitions status to 'open'
      const assignRes = await fetch(`${baseUrl}/tickets/${ticketId}`, {
        method: 'PUT',
        headers: authHeaders(agent.token, {
          'content-type': 'application/json',
        }),
        body: JSON.stringify({ assignedAgentId: agent.id }),
      });
      expect(assignRes.status).toBe(200);
      const assignBody = (await assignRes.json()) as {
        data: {
          ticket: { status: string; assignedAgent: { id: string } | null };
        };
      };
      expect(assignBody.data.ticket.status).toBe('open');
      expect(assignBody.data.ticket.assignedAgent?.id).toBe(agent.id);

      // Customer A can no longer edit or delete once status != 'new'
      expect(
        (
          await fetch(`${baseUrl}/tickets/${ticketId}`, {
            method: 'PUT',
            headers: authHeaders(customerA.token, {
              'content-type': 'application/json',
            }),
            body: JSON.stringify({ subject: 'Late edit' }),
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(`${baseUrl}/tickets/${ticketId}`, {
            method: 'DELETE',
            headers: authHeaders(customerA.token),
          })
        ).status,
      ).toBe(403);

      // 8. Internal notes hidden from customer in SQL; customer cannot create internal note
      expect(
        (
          await fetch(`${baseUrl}/tickets/${ticketId}/messages`, {
            method: 'POST',
            headers: authHeaders(customerA.token, {
              'content-type': 'application/json',
            }),
            body: JSON.stringify({ message: 'Try internal', isInternal: true }),
          })
        ).status,
      ).toBe(403);

      const internalNoteRes = await fetch(
        `${baseUrl}/tickets/${ticketId}/messages`,
        {
          method: 'POST',
          headers: authHeaders(agent.token, {
            'content-type': 'application/json',
          }),
          body: JSON.stringify({
            message: 'SECRET_INTERNAL_NOTE_ONLY_FOR_AGENTS',
            isInternal: true,
          }),
        },
      );
      expect(internalNoteRes.status).toBe(201);

      // Customer detail never exposes internal notes or aiAnalysis
      const custDetailRes = await fetch(`${baseUrl}/tickets/${ticketId}`, {
        headers: authHeaders(customerA.token),
      });
      expect(custDetailRes.status).toBe(200);
      const custDetailText = await custDetailRes.text();
      expect(custDetailText).not.toContain(
        'SECRET_INTERNAL_NOTE_ONLY_FOR_AGENTS',
      );
      expect(custDetailText).not.toContain('aiAnalysis');

      // Agent public reply sets firstResponseAt once
      const firstReplyRes = await fetch(
        `${baseUrl}/tickets/${ticketId}/messages`,
        {
          method: 'POST',
          headers: authHeaders(agent.token, {
            'content-type': 'application/json',
          }),
          body: JSON.stringify({ message: 'We are issuing your refund now.' }),
        },
      );
      expect(firstReplyRes.status).toBe(201);

      const afterFirstReply = (await (
        await fetch(`${baseUrl}/tickets/${ticketId}`, {
          headers: authHeaders(agent.token),
        })
      ).json()) as {
        data: {
          ticket: { firstResponseAt: string | null; messages: unknown[] };
        };
      };
      const firstResponseTimestamp =
        afterFirstReply.data.ticket.firstResponseAt;
      expect(firstResponseTimestamp).toBeTruthy();
      expect(afterFirstReply.data.ticket.messages).toHaveLength(2);

      // Agent resolves -> sets resolvedAt; Customer reply reopens -> 'open' & clears resolvedAt
      const resolveRes = await fetch(`${baseUrl}/tickets/${ticketId}`, {
        method: 'PUT',
        headers: authHeaders(agent.token, {
          'content-type': 'application/json',
        }),
        body: JSON.stringify({ status: 'resolved' }),
      });
      expect(resolveRes.status).toBe(200);
      const resolvedBody = (await resolveRes.json()) as {
        data: { ticket: { status: string; resolvedAt: string | null } };
      };
      expect(resolvedBody.data.ticket.status).toBe('resolved');
      expect(resolvedBody.data.ticket.resolvedAt).toBeTruthy();

      const reopenMsg = await fetch(`${baseUrl}/tickets/${ticketId}/messages`, {
        method: 'POST',
        headers: authHeaders(customerA.token, {
          'content-type': 'application/json',
        }),
        body: JSON.stringify({ message: 'Actually I still see the charge.' }),
      });
      expect(reopenMsg.status).toBe(201);

      const reopened = (await (
        await fetch(`${baseUrl}/tickets/${ticketId}`, {
          headers: authHeaders(agent.token),
        })
      ).json()) as {
        data: {
          ticket: {
            status: string;
            resolvedAt: string | null;
            firstResponseAt: string | null;
          };
        };
      };
      expect(reopened.data.ticket.status).toBe('open');
      expect(reopened.data.ticket.resolvedAt).toBeNull();
      expect(reopened.data.ticket.firstResponseAt).toBe(firstResponseTimestamp);

      // 9. Stats, agents list, escaped search, pagination bounds, invalid UUID
      const statsRes = await fetch(`${baseUrl}/tickets/stats`, {
        headers: authHeaders(agent.token),
      });
      expect(statsRes.status).toBe(200);
      const statsBody = (await statsRes.json()) as {
        data: { total: number; open: number };
      };
      expect(statsBody.data.total).toBeGreaterThanOrEqual(1);
      expect(statsBody.data.open).toBeGreaterThanOrEqual(1);

      const agentsRes = await fetch(`${baseUrl}/agents`, {
        headers: authHeaders(agent.token),
      });
      expect(agentsRes.status).toBe(200);
      const agentsBody = (await agentsRes.json()) as {
        data: Array<{ id: string; email: string }>;
      };
      expect(agentsBody.data.some((a) => a.id === agent.id)).toBe(true);

      // Literal '%' search matches '100% billing mismatch'
      const searchRes = await fetch(
        `${baseUrl}/tickets?q=${encodeURIComponent('100%')}&sort=priority&order=desc`,
        { headers: authHeaders(agent.token) },
      );
      expect(searchRes.status).toBe(200);
      const searchBody = (await searchRes.json()) as {
        data: Array<{ id: string }>;
      };
      expect(searchBody.data.some((t) => t.id === ticketId)).toBe(true);

      // Out-of-range page -> 200 empty; limit > 100 -> 400; bad UUID -> 400
      const emptyPage = await fetch(`${baseUrl}/tickets?page=999`, {
        headers: authHeaders(customerA.token),
      });
      expect(emptyPage.status).toBe(200);
      expect(
        ((await emptyPage.json()) as { data: unknown[] }).data,
      ).toHaveLength(0);

      expect(
        (
          await fetch(`${baseUrl}/tickets?limit=1000`, {
            headers: authHeaders(agent.token),
          })
        ).status,
      ).toBe(400);

      expect(
        (
          await fetch(`${baseUrl}/tickets/not-a-uuid`, {
            headers: authHeaders(agent.token),
          })
        ).status,
      ).toBe(400);

      // 10. Agent deletes ticket -> 204 and cleans up attachment blob from storage
      const deleteRes = await fetch(`${baseUrl}/tickets/${ticketId}`, {
        method: 'DELETE',
        headers: authHeaders(agent.token),
      });
      expect(deleteRes.status).toBe(204);
      expect(blobStorage.listPathnames()).toHaveLength(0);

      // Remove from cleanup list since already deleted
      const idx = createdTicketIds.indexOf(ticketId);
      if (idx !== -1) createdTicketIds.splice(idx, 1);

      // Confirm deleted in DB
      const remaining = await database.query(
        async (client) =>
          client
            .select({ id: tickets.id })
            .from(tickets)
            .where(eq(tickets.id, ticketId)),
        'test.verify.deleted',
      );
      expect(remaining.isOk() && remaining.value.length === 0).toBe(true);
    });
  },
);
