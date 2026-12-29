import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  aiJobs,
  eq,
  idempotencyKeys,
  ilike,
  inArray,
  messages,
  sql,
  ticketAiAnalyses,
  tickets,
  users,
  type DatabaseClient,
} from '@support-system/db';
import { AppErrors, err, ok } from '@support-system/result';
import { AiService } from '@/ai/ai.service.js';
import { AiJobRunner } from '@/ai/jobs.js';
import type { AiProvider } from '@/ai/provider.js';
import { enqueueClassification } from '@/ai/queue.js';
import { createApp } from '@/app.js';
import config from '@/config/environment.js';
import { startServer, type RunningServer } from '@/server.js';
import database from '@/utils/db.js';
import { hashPassword } from '@/utils/password.js';
import {
  InMemoryBlobStorage,
  buildAttachmentPathname,
  resetBlobStorage,
  setBlobStorage,
} from '@/utils/storage.js';

const databaseUrl =
  config.testDatabaseUrl ??
  (process.env.RUN_DB_INTEGRATION === 'true' ? config.databaseUrl : undefined);

const PASSWORD = 'Password123';

describe.skipIf(!databaseUrl)('races, retries and lost connections', () => {
  const files = new InMemoryBlobStorage('private');
  const userIds: string[] = [];
  let server: RunningServer;
  let base = '';
  let customer: { id: string; token: string };
  let agent: { id: string; token: string };

  async function run<T>(fn: (client: DatabaseClient) => Promise<T>) {
    const result = await database.query(fn, 'test');
    if (result.isErr()) throw result.error;
    return result.value;
  }

  async function login(role: 'customer' | 'agent', name: string) {
    const email = `rel-${role}-${randomUUID()}@example.com`;
    const passwordHash = await hashPassword(PASSWORD);
    const [row] = await run((client) =>
      client
        .insert(users)
        .values({ name, email, passwordHash, role })
        .returning({ id: users.id }),
    );
    userIds.push(row!.id);
    const res = await post('/auth/login', { email, password: PASSWORD });
    const body = (await res.json()) as { data: { token: string } };
    return { id: row!.id, token: body.data.token };
  }

  function post(
    path: string,
    body: unknown,
    options: { token?: string; key?: string; signal?: AbortSignal } = {},
  ) {
    return fetch(`${base}${path}`, {
      method: 'POST',
      signal: options.signal,
      headers: {
        'content-type': 'application/json',
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.key ? { 'idempotency-key': options.key } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  async function newTicket(values: Partial<typeof tickets.$inferInsert> = {}) {
    const [row] = await run((client) =>
      client
        .insert(tickets)
        .values({
          customerId: customer.id,
          subject: 'Export button does nothing',
          description: 'Clicking export on the reports page has no effect.',
          ...values,
        })
        .returning(),
    );
    return row!;
  }

  const getTicket = async (id: string) =>
    (await run((c) => c.select().from(tickets).where(eq(tickets.id, id))))[0]!;
  const countMessages = async (id: string) =>
    (
      await run((c) =>
        c.select().from(messages).where(eq(messages.ticketId, id)),
      )
    ).length;

  beforeAll(async () => {
    setBlobStorage(files);
    server = await startServer({
      expressApp: createApp({
        host: '127.0.0.1',
        rateLimit: { globalMax: 1000, authMax: 1000 },
      }),
      port: 0,
      host: '127.0.0.1',
      databaseUrl,
      registerProcessHandlers: false,
      exitOnShutdown: false,
    });
    base = `http://127.0.0.1:${server.port}/api`;
    customer = await login('customer', 'Reliability Customer');
    agent = await login('agent', 'Reliability Agent');
  }, 20_000);

  afterAll(async () => {
    await run((c) =>
      c.delete(tickets).where(inArray(tickets.customerId, userIds)),
    );
    await run((c) => c.delete(users).where(inArray(users.id, userIds)));
    await run((c) => c.delete(users).where(ilike(users.email, 'rel-reg-%')));
    await server.shutdown('test', 0);
    resetBlobStorage();
  });

  it('creates one account for concurrent sign-ups that share a key, and stores no guessable body hash', async () => {
    const key = `reg-${randomUUID()}`;
    const body = {
      name: 'Twin Signup',
      email: `rel-reg-${randomUUID()}@example.com`,
      password: PASSWORD,
      confirmPassword: PASSWORD,
    };
    const responses = await Promise.all(
      Array.from({ length: 4 }, () => post('/auth/register', body, { key })),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    const ids = await Promise.all(
      responses.map(async (r) => {
        const json = (await r.json()) as { data: { user: { id: string } } };
        return json.data.user.id;
      }),
    );
    expect(new Set(ids).size).toBe(1);
    expect(
      responses.filter((r) => r.headers.get('idempotency-replayed')),
    ).toHaveLength(3);

    const [row] = await run((c) =>
      c.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, key)),
    );
    expect(row?.status).toBe('completed');
    expect(JSON.stringify(row)).not.toContain(PASSWORD);

    const changed = await post(
      '/auth/register',
      { ...body, name: 'Someone Else' },
      { key },
    );
    expect(changed.status).toBe(409);
  });

  it('stores one message when the client gives up and retries', async () => {
    const ticket = await newTicket();
    const path = `/tickets/${ticket.id}/messages`;
    const body = { message: 'Any news on this?' };
    const key = `msg-${randomUUID()}`;

    // Hold the ticket row so the first request is still waiting when we leave.
    await database.tx(async (tx) => {
      await tx
        .select()
        .from(tickets)
        .where(eq(tickets.id, ticket.id))
        .for('update');
      const abort = new AbortController();
      const first = post(path, body, {
        token: customer.token,
        key,
        signal: abort.signal,
      });
      setTimeout(() => abort.abort(), 150);
      await expect(first).rejects.toThrow();
    });

    const retry = await post(path, body, { token: customer.token, key });
    expect(retry.status).toBe(201);
    expect(await countMessages(ticket.id)).toBe(1);
  });

  it('keeps a key usable after a request that failed', async () => {
    const key = `retry-${randomUUID()}`;
    const id = randomUUID();
    const body = { message: 'Hello again' };
    const options = { token: customer.token, key };
    expect((await post(`/tickets/${id}/messages`, body, options)).status).toBe(
      404,
    );
    await newTicket({ id });
    expect((await post(`/tickets/${id}/messages`, body, options)).status).toBe(
      201,
    );
  });

  it('keeps one file when an upload is replayed', async () => {
    const key = `file-${randomUUID()}`;
    const send = () => {
      const form = new FormData();
      form.append('subject', 'Broken invoice');
      form.append('description', 'The attached invoice shows a wrong total.');
      form.append(
        'attachment',
        new Blob(['total: 10'], { type: 'text/plain' }),
        'invoice.txt',
      );
      return fetch(`${base}/tickets`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${customer.token}`,
          'idempotency-key': key,
        },
        body: form,
      });
    };
    const before = files.listPathnames().length;
    const statuses = (await Promise.all([send(), send(), send()])).map(
      (r) => r.status,
    );
    expect(statuses).toEqual([201, 201, 201]);
    expect(files.listPathnames()).toHaveLength(before + 1);
  });

  it('keeps a browser-uploaded file when the create is retried or its key is misused', async () => {
    const pathname = buildAttachmentPathname(customer.id, '.txt');
    await files.put({
      pathname,
      body: Buffer.from('total: 10'),
      contentType: 'text/plain',
    });
    const body = {
      subject: 'Broken invoice',
      description: 'The attached invoice shows a wrong total.',
      attachment: { pathname, originalName: 'invoice.txt' },
    };
    const options = { token: customer.token, key: `blob-${randomUUID()}` };
    const responses = [
      await post('/tickets', body, options),
      await post('/tickets', body, options),
      await post('/tickets', { ...body, subject: 'Another one' }, options),
    ];
    expect(responses.map((r) => r.status)).toEqual([201, 201, 409]);
    expect(responses[1]!.headers.get('idempotency-replayed')).toBe('true');
    expect(files.listPathnames()).toContain(pathname);
  });

  it('refuses an agent update based on an old version of the ticket', async () => {
    const ticket = await newTicket();
    const update = (body: object) =>
      fetch(`${base}/tickets/${ticket.id}`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${agent.token}`,
        },
        body: JSON.stringify(body),
      });

    const both = await Promise.all([
      update({ priority: 'high', expectedVersion: 1 }),
      update({ priority: 'low', expectedVersion: 1 }),
    ]);
    expect(both.map((r) => r.status).toSorted()).toEqual([200, 409]);
    expect((await getTicket(ticket.id)).version).toBe(2);
    expect((await update({ priority: 'urgent' })).status).toBe(200);
  });

  it('does not reveal internal notes through updatedAt', async () => {
    const ticket = await newTicket();
    const note = await post(
      `/tickets/${ticket.id}/messages`,
      { message: 'Looks like fraud', isInternal: true },
      { token: agent.token },
    );
    expect(note.status).toBe(201);
    expect((await getTicket(ticket.id)).updatedAt).toEqual(ticket.updatedAt);
  });

  it('searches by customer for agents only, and sorts by urgency', async () => {
    const marker = randomUUID().slice(0, 8);
    for (const priority of ['low', 'urgent', 'medium', 'high'] as const) {
      await newTicket({ subject: `Case ${marker}`, priority });
    }
    const list = async (query: string, token: string) => {
      const res = await fetch(`${base}/tickets?${query}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      return (await res.json()) as {
        data: { priority: string }[];
        meta: { total: number };
      };
    };
    const sorted = await list(`q=${marker}&sort=priority`, agent.token);
    expect(sorted.data.map((t) => t.priority)).toEqual([
      'urgent',
      'high',
      'medium',
      'low',
    ]);
    expect(sorted.meta.total).toBe(4);

    const byName = 'q=reliability%20customer';
    expect((await list(byName, agent.token)).meta.total).toBeGreaterThan(3);
    expect((await list(byName, customer.token)).meta.total).toBe(0);
  });

  it('survives the database closing its idle connections', async () => {
    await Promise.all(
      [1, 2, 3].map(() => run((c) => c.execute(sql`select pg_sleep(0.05)`))),
    );
    await run((c) =>
      c.execute(sql`
        select pg_terminate_backend(pid) from pg_stat_activity
        where datname = current_database()
          and state = 'idle' and pid <> pg_backend_pid()`),
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await fetch(`${base}/health`)).status).toBe(200);
  });

  describe('classification jobs', () => {
    const ai = config.ai as { isConfigured: boolean };
    const wasConfigured = ai.isConfigured;
    beforeAll(() => {
      ai.isConfigured = true;
    });
    afterAll(() => {
      ai.isConfigured = wasConfigured;
    });

    const enqueue = (id: string) =>
      database.tx((tx) => enqueueClassification(tx, id));
    const getJob = async (id: string) =>
      (
        await run((c) => c.select().from(aiJobs).where(eq(aiJobs.ticketId, id)))
      )[0];
    const makeDue = (id: string) =>
      run((c) =>
        c
          .update(aiJobs)
          .set({ runAfter: new Date(0) })
          .where(eq(aiJobs.ticketId, id)),
      );

    function serviceReturning(
      answer: (user: string) => Promise<string | undefined>,
    ) {
      const provider: AiProvider = {
        name: 'fake',
        model: 'fake',
        async completeJson(req) {
          const summary = await answer(req.user);
          if (summary === undefined) {
            return err(AppErrors.externalService('ai', 'down'));
          }
          return ok({
            value: {
              category: 'technical',
              priority: 'medium',
              summary,
              suggestedResolution: 'Ask for the browser version.',
            },
            usage: { inputTokens: 1, outputTokens: 1 },
          });
        },
        completeText: () => Promise.reject(new Error('unused')),
      };
      return new AiService({ provider });
    }
    const getSummary = async (id: string) =>
      (
        await run((c) =>
          c
            .select()
            .from(ticketAiAnalyses)
            .where(eq(ticketAiAnalyses.ticketId, id)),
        )
      )[0]?.summary;

    it('retries with a delay, then gives up after three attempts', async () => {
      const ticket = await newTicket();
      await enqueue(ticket.id);
      const runner = new AiJobRunner(
        serviceReturning(() => Promise.resolve(undefined)),
      );
      await runner.drain();
      const job = await getJob(ticket.id);
      expect(job?.attempts).toBe(1);
      expect(job!.runAfter.getTime()).toBeGreaterThan(Date.now() + 20_000);

      await makeDue(ticket.id);
      await runner.drain();
      await makeDue(ticket.id);
      await runner.drain();
      expect(await getJob(ticket.id)).toBeUndefined();
    });

    it('gives each job to one worker', async () => {
      const created = await Promise.all([
        newTicket(),
        newTicket(),
        newTicket(),
      ]);
      for (const t of created) await enqueue(t.id);
      let calls = 0;
      const service = serviceReturning(() => {
        calls += 1;
        return Promise.resolve('Export is broken.');
      });
      await Promise.all([1, 2, 3].map(() => new AiJobRunner(service).drain()));
      expect(calls).toBe(3);
      expect(await getSummary(created[0]!.id)).toBe('Export is broken.');
    });

    it('classifies again when the ticket is edited during a run', async () => {
      const ticket = await newTicket();
      await enqueue(ticket.id);
      let calls = 0;
      const service = serviceReturning(async () => {
        calls += 1;
        if (calls === 1) await enqueue(ticket.id);
        // No digits: a number that isn't in the ticket is rejected.
        return calls === 1 ? 'First run.' : 'Second run.';
      });
      await new AiJobRunner(service).drain();
      expect(calls).toBe(2);
      expect(await getSummary(ticket.id)).toBe('Second run.');
      expect(await getJob(ticket.id)).toBeUndefined();
    });

    it('never replaces a newer analysis with an older one', async () => {
      const ticket = await newTicket();
      let releaseSlow!: () => void;
      const slowGate = new Promise<void>((resolve) => {
        releaseSlow = resolve;
      });
      const slow = serviceReturning(async () => {
        await slowGate;
        return 'Old reading';
      }).analyseStoredTicket(ticket.id);
      await new Promise((resolve) => setTimeout(resolve, 20));
      await serviceReturning(() =>
        Promise.resolve('New reading'),
      ).analyseStoredTicket(ticket.id);
      releaseSlow();
      await slow;
      expect(await getSummary(ticket.id)).toBe('New reading');
    });
  });
});
