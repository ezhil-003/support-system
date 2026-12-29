import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  aiUsage,
  answerCache,
  eq,
  inArray,
  kbChunks,
  kbGaps,
  messages,
  ticketSummaries,
  tickets,
  users,
} from '@support-system/db';
import { ticketAnalyticsResponseDataSchema } from '@support-system/contracts';
import { ok } from '@support-system/result';
import { createAnswerCache } from '@/ai/answer-cache.js';
import { AiService } from '@/ai/ai.service.js';
import type { AiProvider, CompleteJsonRequest } from '@/ai/provider.js';
import { checkDailyBudget, recordUsage } from '@/ai/usage.js';
import config from '@/config/environment.js';
import {
  KnowledgeService,
  resolveKnowledgeDir,
} from '@/knowledge/knowledge.service.js';
import { createArticleRetriever } from '@/retrieval/articles.js';
import type { Embedder } from '@/retrieval/embedder.js';
import {
  embedPending,
  syncArticleIndex,
  syncResolvedTickets,
} from '@/retrieval/indexer.js';
import { findSimilarTickets } from '@/retrieval/tickets.js';
import { insightsService } from '@/services/insights.service.js';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import database, { initDatabase } from '@/utils/db.js';

const integrationDbUrl =
  config.testDatabaseUrl ??
  (process.env.RUN_DB_INTEGRATION === 'true' ? config.databaseUrl : undefined);

/** Deterministic stand-in: texts that share words get vectors that are close. */
const fakeEmbedder: Embedder = {
  model: 'fake-embedder',
  async embed(texts) {
    return ok(
      texts.map((text) => {
        const vector = Array<number>(1024).fill(0);
        for (const word of text.toLowerCase().match(/[a-z]{3,}/g) ?? []) {
          let hash = 0;
          for (const ch of word) hash = (hash * 31 + ch.charCodeAt(0)) % 1024;
          vector[hash] = (vector[hash] ?? 0) + 1;
        }
        const length = Math.hypot(...vector) || 1;
        return vector.map((value) => value / length);
      }),
    );
  },
};

const usage = { inputTokens: 100, outputTokens: 20 };

function providerReturning(
  answer: (request: CompleteJsonRequest) => unknown,
): AiProvider & { requests: CompleteJsonRequest[] } {
  const requests: CompleteJsonRequest[] = [];
  return {
    requests,
    name: 'fake',
    model: 'fake-model',
    async completeJson(request) {
      requests.push(request);
      return ok({ value: answer(request), usage });
    },
    async completeText() {
      return ok({ text: '', usage });
    },
  };
}

describe.skipIf(!integrationDbUrl)(
  'retrieval, summaries, budget and cache against PostgreSQL',
  () => {
    const userIds: string[] = [];
    const ticketIds: string[] = [];
    let agent: AuthenticatedUser;
    let customer: AuthenticatedUser;
    const knowledge = new KnowledgeService({
      retriever: createArticleRetriever(fakeEmbedder),
    });

    async function createUser(role: 'agent' | 'customer') {
      const created = await database.query(async (client) =>
        client
          .insert(users)
          .values({
            name: `Feature ${role}`,
            email: `feature-${randomUUID()}@example.com`,
            passwordHash: 'not-used',
            role,
          })
          .returning(),
      );
      if (created.isErr()) throw created.error;
      const row = created.value[0]!;
      userIds.push(row.id);
      return { ...row, sessionId: randomUUID() } as AuthenticatedUser;
    }

    async function createTicket(
      subject: string,
      description: string,
      reply?: string,
      status: 'open' | 'resolved' = 'open',
    ) {
      const created = await database.tx(async (tx) => {
        const [ticket] = await tx
          .insert(tickets)
          .values({
            customerId: customer.id,
            subject,
            description,
            status,
            category: 'billing',
          })
          .returning();
        if (reply) {
          await tx.insert(messages).values({
            ticketId: ticket!.id,
            senderId: agent.id,
            message: reply,
          });
        }
        return ticket!;
      });
      if (created.isErr()) throw created.error;
      ticketIds.push(created.value.id);
      return created.value;
    }

    beforeAll(async () => {
      const connected = await initDatabase(integrationDbUrl);
      if (connected.isErr()) throw connected.error;
      agent = await createUser('agent');
      customer = await createUser('customer');
      knowledge.load({ dir: resolveKnowledgeDir(), strategy: 'rag' });
      await database.query(async (client) => client.delete(answerCache));
    }, 20_000);

    afterAll(async () => {
      await database.query(async (client) => {
        await client.delete(tickets).where(inArray(tickets.id, ticketIds));
        await client.delete(aiUsage).where(inArray(aiUsage.userId, userIds));
        await client.delete(users).where(inArray(users.id, userIds));
        await client.delete(answerCache);
        await client
          .delete(kbGaps)
          .where(eq(kbGaps.question, 'Do you ship to [email] on Mars?'));
        await client.delete(kbChunks);
      });
      await database.close();
    });

    it('indexes the articles once and finds the right one', async () => {
      const concepts = [...knowledge.getActiveConcepts()];
      const first = await syncArticleIndex(concepts);
      expect(first.isOk()).toBe(true);
      expect((await embedPending(fakeEmbedder)).isOk()).toBe(true);
      const second = await syncArticleIndex(concepts);
      expect(second.isOk() && second.value).toEqual({ written: 0, removed: 0 });

      const found = await knowledge.search('How long do refunds take?');
      expect(found.isOk() && found.value?.map((c) => c.id)).toContain(
        'billing/request-refund',
      );
    });

    it('works on keywords alone when nothing can be embedded', async () => {
      const lexicalOnly = new KnowledgeService({
        retriever: createArticleRetriever(null),
      });
      lexicalOnly.load({ dir: resolveKnowledgeDir(), strategy: 'rag' });

      const found = await lexicalOnly.search('reset my forgotten password');
      expect(found.isOk() && found.value?.[0]?.id).toBe(
        'account/reset-password',
      );
      const nothing = await lexicalOnly.search('giraffe volcano');
      expect(nothing.isOk() && nothing.value).toEqual([]);
    });

    it('remembers resolved tickets, redacted, and forgets reopened ones', async () => {
      const solved = await createTicket(
        'Invoice charged twice',
        'My card 4111 1111 1111 1111 was charged twice, write to me at a@b.com',
        'Hi Chris,\nWe refunded the duplicate invoice charge.\nBest regards,\nSupport Team',
        'resolved',
      );
      expect((await syncResolvedTickets()).isOk()).toBe(true);

      const current = {
        id: randomUUID(),
        subject: 'Charged twice on invoice',
        description: 'The invoice was charged twice',
      };
      const found = await findSimilarTickets(current, 3, fakeEmbedder);
      const match = found.isOk()
        ? found.value.find((item) => item.ticketId === solved.id)
        : undefined;
      expect(match?.summary).toContain('refunded the duplicate');
      expect(match?.summary).not.toContain('4111');
      expect(match?.summary).not.toContain('a@b.com');
      expect(match?.summary).not.toContain('Hi Chris');

      await database.query(async (client) =>
        client
          .update(tickets)
          .set({ status: 'open' })
          .where(eq(tickets.id, solved.id)),
      );
      const after = await findSimilarTickets(current, 3, fakeEmbedder);
      expect(
        after.isOk() && after.value.map((item) => item.ticketId),
      ).not.toContain(solved.id);
    });

    it('summarizes only what is new, and nothing when nothing is', async () => {
      const ticket = await createTicket(
        'App crashes',
        'The app crashes when I open the reports page.',
        'We are looking at the reports page.',
      );
      const provider = providerReturning(() => ({
        summary: 'The reports page crashes and the team is looking.',
      }));
      const service = new AiService({ provider, knowledge, cache: null });

      const first = await service.summarizeTicket(agent, {
        ticketId: ticket.id,
      });
      expect(first.isOk() && first.value.newMessages).toBe(1);

      const again = await service.summarizeTicket(agent, {
        ticketId: ticket.id,
      });
      expect(again.isOk() && again.value.newMessages).toBe(0);
      expect(provider.requests).toHaveLength(1);

      await database.query(async (client) => {
        await client.insert(messages).values([
          {
            ticketId: ticket.id,
            senderId: customer.id,
            message: 'Still broken today.',
          },
          {
            ticketId: ticket.id,
            senderId: agent.id,
            message: 'INTERNAL: customer is on the legacy plan',
            isInternal: true,
          },
        ]);
      });
      const third = await service.summarizeTicket(agent, {
        ticketId: ticket.id,
      });
      expect(third.isOk() && third.value.newMessages).toBe(1);
      const prompt = provider.requests[1]!.user;
      expect(prompt).toContain('Still broken today.');
      expect(prompt).toContain('<previous_summary>');
      expect(prompt).not.toContain('We are looking at the reports page.');
      expect(prompt).not.toContain('INTERNAL');

      await database.query(async (client) =>
        client
          .delete(ticketSummaries)
          .where(eq(ticketSummaries.ticketId, ticket.id)),
      );
    });

    it('stops a user who has spent the daily budget', async () => {
      const spender = await createUser('customer');
      await recordUsage({
        feature: 'chat',
        model: 'fake-model',
        userId: spender.id,
        usage: { inputTokens: 900, outputTokens: 200 },
        latencyMs: 1,
        outcome: 'answered',
      });
      expect((await checkDailyBudget(spender.id, 2000)).isOk()).toBe(true);
      const over = await checkDailyBudget(spender.id, 1000);
      expect(over.isErr() && over.error._tag).toBe('RateLimitedError');
    });

    it('answers a repeated question from the cache without the model', async () => {
      const provider = providerReturning(() => ({
        answered: true,
        answer: 'You can ask for a refund within 14 days of the charge.',
        sourceIds: ['billing/request-refund'],
        evidence: ['You can ask for a refund within 14 days of the charge.'],
      }));
      const service = new AiService({
        provider,
        knowledge,
        cache: createAnswerCache(fakeEmbedder),
      });
      const ask = () =>
        service.answerQuestion(
          { message: 'Can I get a refund for a charge?', history: [] },
          { actor: customer },
        );

      const first = await ask();
      expect(first.isOk() && first.value.answered).toBe(true);
      const second = await ask();
      expect(second.isOk() && second.value).toEqual(
        first.isOk() ? first.value : undefined,
      );
      expect(provider.requests).toHaveLength(1);
    });

    it('notes an unanswered question, redacted, for the agents', async () => {
      const service = new AiService({
        provider: providerReturning(() => ({
          answered: false,
          answer: '',
          sourceIds: [],
          evidence: [],
        })),
        knowledge,
        cache: null,
      });
      await service.answerQuestion(
        { message: 'Do you ship to me@example.com on Mars?', history: [] },
        { actor: customer },
      );

      const report = await insightsService.aiAnalytics();
      const gaps = report.isOk() ? report.value.gaps : [];
      expect(gaps.map((g) => g.question)).toContain(
        'Do you ship to [email] on Mars?',
      );
      expect(report.isOk() && report.value.days).toHaveLength(7);
    });

    it('reports ticket analytics and suggests an assignee', async () => {
      const ticket = await createTicket('Plan question', 'Which plan am I on?');
      // A response "before" the ticket existed must not give a negative average.
      await database.query((client) =>
        client
          .update(tickets)
          .set({ firstResponseAt: new Date(Date.now() - 86_400_000 * 30) })
          .where(eq(tickets.id, ticket.id)),
      );
      const analytics = await insightsService.ticketAnalytics();
      expect(analytics.isOk() && analytics.value.createdByDay).toHaveLength(14);
      expect(
        ticketAnalyticsResponseDataSchema.safeParse(
          analytics.isOk() && analytics.value,
        ).error,
      ).toBeUndefined();

      const suggested = await insightsService.assigneeSuggestions(ticket.id);
      expect(suggested.isOk() && suggested.value.length).toBeGreaterThan(0);
    });
  },
);
