import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  eq,
  inArray,
  messages,
  tickets,
  users,
  type DatabaseClient,
} from '@support-system/db';
import { ok } from '@support-system/result';
import config from '@/config/environment.js';
import {
  KnowledgeService,
  resolveKnowledgeDir,
} from '@/knowledge/knowledge.service.js';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import database, { initDatabase } from '@/utils/db.js';
import {
  AiService,
  CHAT_NO_TICKETS,
  CHAT_TICKETS_FOUND,
} from './ai.service.js';
import { createCustomerTools } from './customer-tools.js';
import type { AiProvider, CompleteJsonRequest } from './provider.js';

const databaseUrl =
  config.testDatabaseUrl ??
  (process.env.RUN_DB_INTEGRATION === 'true' ? config.databaseUrl : undefined);

describe.skipIf(!databaseUrl)('AI features on real tickets', () => {
  let ada: AuthenticatedUser;
  let bob: AuthenticatedUser;
  let empty: AuthenticatedUser;
  let agent: AuthenticatedUser;
  let adaTicket: string;
  let bobTicket: string;

  async function run<T>(fn: (client: DatabaseClient) => Promise<T>) {
    const result = await database.query(fn, 'test');
    if (result.isErr()) throw result.error;
    return result.value;
  }

  async function newUser(name: string, role: 'customer' | 'agent') {
    const [row] = await run((c) =>
      c
        .insert(users)
        .values({
          name,
          email: `ai-${randomUUID()}@example.com`,
          passwordHash: 'x',
          role,
        })
        .returning(),
    );
    return { ...row!, sessionId: randomUUID() };
  }

  async function newTicket(customer: AuthenticatedUser, subject: string) {
    const [row] = await run((c) =>
      c
        .insert(tickets)
        .values({
          customerId: customer.id,
          subject,
          description: `${subject}, since this morning.`,
          status: 'in_progress',
        })
        .returning(),
    );
    return row!.id;
  }

  function serviceWith(
    answer: (req: CompleteJsonRequest) => Promise<unknown>,
  ): AiService {
    const knowledge = new KnowledgeService();
    knowledge.load({ dir: resolveKnowledgeDir('./knowledge') });
    const provider: AiProvider = {
      name: 'fake',
      model: 'fake',
      completeJson: async (req) =>
        ok({
          value: await answer(req),
          usage: { inputTokens: 1, outputTokens: 1 },
        }),
      completeText: () => Promise.reject(new Error('unused')),
    };
    return new AiService({ provider, knowledge });
  }

  beforeAll(async () => {
    const connected = await initDatabase(databaseUrl);
    if (connected.isErr()) throw connected.error;
    ada = await newUser('Ada Customer', 'customer');
    bob = await newUser('Bob Customer', 'customer');
    empty = await newUser('Eve Customer', 'customer');
    agent = await newUser('Gus Agent', 'agent');
    adaTicket = await newTicket(ada, 'Printer offline');
    bobTicket = await newTicket(bob, 'Secret merger');
    await run((c) =>
      c.insert(messages).values([
        {
          ticketId: adaTicket,
          senderId: agent.id,
          message: 'We are checking your printer.',
        },
        {
          ticketId: adaTicket,
          senderId: agent.id,
          message: 'INTERNAL suspicious account',
          isInternal: true,
        },
      ]),
    );
  });

  afterAll(async () => {
    const ids = [ada, bob, empty, agent].map((u) => u.id);
    await run((c) => c.delete(tickets).where(inArray(tickets.customerId, ids)));
    await run((c) => c.delete(users).where(inArray(users.id, ids)));
    await database.close();
  });

  it("gives the model only the signed-in customer's tickets, without internal notes", async () => {
    const { tools } = createCustomerTools(ada);
    const list = JSON.stringify(await tools.list_my_tickets!.execute({}));
    expect(list).toContain('Printer offline');
    expect(list).not.toContain('Secret merger');
    // What a model really sends for "no filter": the same list, not an error.
    const unfiltered = await tools.list_my_tickets!.execute({ status: 'None' });
    expect(JSON.stringify(unfiltered)).toBe(list);

    const own = JSON.stringify(
      await tools.get_my_ticket!.execute({ ticketId: adaTicket }),
    );
    expect(own).toContain('We are checking your printer.');
    expect(own).not.toContain('INTERNAL');

    expect(await tools.get_my_ticket!.execute({ ticketId: bobTicket })).toEqual(
      { error: 'No such ticket' },
    );
    expect(() => createCustomerTools(agent)).toThrow();
  });

  it('answers about a ticket only when it was looked up, with the status from the database', async () => {
    const reply = (ticketId: string) => ({
      answered: true,
      answer: `An agent is working on it (ID: ${ticketId}).`,
      sourceIds: [],
      evidence: [],
      ticketIds: [ticketId],
    });
    const question = { message: 'Any news on my printer?', history: [] };

    const looked = await serviceWith(async (req) => {
      await req.tools!.list_my_tickets!.execute({});
      return reply(adaTicket);
    }).answerQuestion(question, { actor: ada });
    expect(looked.isOk() && looked.value.tickets).toEqual([
      { id: adaTicket, subject: 'Printer offline', status: 'in_progress' },
    ]);
    expect(looked.isOk() && looked.value.answer).toBe(
      'An agent is working on it.',
    );

    // Claimed without looking, or somebody else's ticket: not an answer.
    for (const id of [adaTicket, bobTicket]) {
      const guessed = await serviceWith(async (req) => {
        if (id === bobTicket) {
          await req.tools!.get_my_ticket!.execute({ ticketId: id });
        }
        return reply(id);
      }).answerQuestion(question, { actor: ada });
      expect(guessed.isOk() && guessed.value.answered).toBe(false);
    }
  });

  it('shows the tickets it found when the model has no answer about them', async () => {
    const result = await serviceWith(async (req) => {
      await req.tools!.list_my_tickets!.execute({});
      return { answered: false, answer: '', sourceIds: [], evidence: [] };
    }).answerQuestion(
      { message: 'Close my printer ticket', history: [] },
      { actor: ada },
    );
    expect(result.isOk() && result.value).toMatchObject({
      answer: CHAT_TICKETS_FOUND,
      tickets: [{ id: adaTicket }],
    });
  });

  it('has a draft rewritten when it names a number nobody gave it', async () => {
    const hints: string[] = [];
    const result = await serviceWith(async (req) => {
      hints.push(req.user);
      const days = hints.length === 1 ? ' within 97 days' : '';
      return { reply: `Hi Ada,\n\nWe will reply${days}.`, articleIds: [] };
    }).generateResponse({ ticketId: adaTicket, tone: 'friendly' });
    expect(result.isOk() && result.value.draft).toBe(
      'Hi Ada,\n\nWe will reply.',
    );
    expect(hints[1]).toContain('97');
  });

  it('states plainly that there are no tickets, and gives agents no lookups', async () => {
    const none = await serviceWith(async (req) => {
      await req.tools!.list_my_tickets!.execute({});
      return { answered: false, answer: '', sourceIds: [], evidence: [] };
    }).answerQuestion(
      { message: 'My tickets?', history: [] },
      { actor: empty },
    );
    expect(none.isOk() && none.value.answer).toBe(CHAT_NO_TICKETS);

    let offered: unknown = 'not called';
    await serviceWith((req) => {
      offered = req.tools;
      return Promise.resolve({
        answered: false,
        answer: '',
        sourceIds: [],
        evidence: [],
      });
    }).answerQuestion(
      { message: 'My tickets?', history: [] },
      { actor: agent },
    );
    expect(offered).toBeUndefined();
  });

  it('drafts from the public conversation and reports only articles it used', async () => {
    await newTicket(ada, 'Earlier scanner problem');
    let prompt = '';
    const result = await serviceWith((req) => {
      prompt = req.user;
      return Promise.resolve({
        reply: 'Hi Ada,\nWe are on it.\nBest regards,\nSupport Team',
        articleIds: ['account/reset-password', 'made/up'],
      });
    }).generateResponse({ ticketId: adaTicket, tone: 'friendly' });

    expect(prompt).toContain('We are checking your printer.');
    expect(prompt).toContain('Earlier scanner problem');
    expect(prompt).not.toContain('INTERNAL');
    expect(prompt).not.toContain('Secret merger');
    expect(result.isOk() && result.value.usedArticleIds).toEqual([
      'account/reset-password',
    ]);
    const stored = await run((c) =>
      c.select().from(messages).where(eq(messages.ticketId, adaTicket)),
    );
    expect(stored).toHaveLength(2);
  });
});
