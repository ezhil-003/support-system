import type {
  AiAnalyticsResponseData,
  AssigneeSuggestionDto,
  SimilarTicketDto,
  TicketAnalyticsResponseData,
} from '@support-system/contracts';
import {
  aiUsage,
  and,
  count,
  desc,
  eq,
  gte,
  kbGaps,
  ne,
  sql,
  tickets,
  users,
} from '@support-system/db';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import { startOfUtcDay } from '@/ai/usage.js';
import { findSimilarTickets } from '@/retrieval/tickets.js';
import database from '@/utils/db.js';

const DAY_MS = 24 * 60 * 60_000;
const TICKET_DAYS = 14;
const AI_DAYS = 7;
const GAP_LIMIT = 8;
const SUGGESTIONS = 3;

/** The last `length` days up to today, so quiet days show as zero. */
function recentDays(length: number, now: Date): string[] {
  const today = startOfUtcDay(now).getTime();
  return Array.from({ length }, (_, index) =>
    new Date(today - (length - 1 - index) * DAY_MS).toISOString().slice(0, 10),
  );
}

async function findTicket(ticketId: string) {
  const found = await database.query(async (client) => {
    const [row] = await client
      .select({
        id: tickets.id,
        subject: tickets.subject,
        description: tickets.description,
        category: tickets.category,
      })
      .from(tickets)
      .where(eq(tickets.id, ticketId))
      .limit(1);
    return row;
  }, 'insights.find_ticket');
  if (found.isErr()) return found;
  return found.value
    ? ok(found.value)
    : err(AppErrors.notFound('Ticket', ticketId));
}

/** Agent-only reads: every route that reaches these requires the agent role. */
export const insightsService = {
  async similarTickets(
    ticketId: string,
  ): Promise<Result<SimilarTicketDto[], AppError>> {
    const ticket = await findTicket(ticketId);
    if (ticket.isErr()) return ticket;
    const found = await findSimilarTickets(ticket.value, SUGGESTIONS);
    if (found.isErr()) return found;
    return ok(
      found.value.map((item) => ({
        ...item,
        resolvedAt: item.resolvedAt?.toISOString() ?? null,
      })),
    );
  },

  /**
   * Who could take a ticket: the least loaded agent, with experience in its
   * category counting in their favour. A proposal; a person assigns.
   */
  async assigneeSuggestions(
    ticketId: string,
  ): Promise<Result<AssigneeSuggestionDto[], AppError>> {
    const ticket = await findTicket(ticketId);
    if (ticket.isErr()) return ticket;

    const openTickets = sql<number>`count(${tickets.id}) filter (where ${tickets.status} <> 'resolved')::int`;
    const resolvedInCategory = sql<number>`count(${tickets.id}) filter (where ${tickets.status} = 'resolved' and ${tickets.category} = ${ticket.value.category})::int`;
    return database.query(
      (client) =>
        client
          .select({
            id: users.id,
            name: users.name,
            openTickets,
            resolvedInCategory,
          })
          .from(users)
          .leftJoin(
            tickets,
            and(
              eq(tickets.assignedAgentId, users.id),
              ne(tickets.id, ticketId),
            ),
          )
          .where(eq(users.role, 'agent'))
          .groupBy(users.id, users.name)
          .orderBy(
            sql`least(${resolvedInCategory}, 10) - 2 * ${openTickets} desc`,
            users.name,
          )
          .limit(SUGGESTIONS),
      'insights.assignees',
    );
  },

  async ticketAnalytics(
    now = new Date(),
  ): Promise<Result<TicketAnalyticsResponseData, AppError>> {
    const days = recentDays(TICKET_DAYS, now);
    const minutesTo = (
      column: typeof tickets.resolvedAt | typeof tickets.firstResponseAt,
    ) =>
      // A time before the ticket existed (imported or hand-edited data) would
      // make the average meaningless, so such rows are left out.
      sql<
        number | null
      >`(avg(extract(epoch from (${column} - ${tickets.createdAt}))) filter (where ${column} >= ${tickets.createdAt}) / 60)::float`;

    const result = await database.query(async (client) => {
      const [byStatus, byCategory, byPriority, created, [averages]] =
        await Promise.all([
          client
            .select({ status: tickets.status, count: count() })
            .from(tickets)
            .groupBy(tickets.status)
            .orderBy(tickets.status),
          client
            .select({ category: tickets.category, count: count() })
            .from(tickets)
            .groupBy(tickets.category)
            .orderBy(tickets.category),
          client
            .select({ priority: tickets.priority, count: count() })
            .from(tickets)
            .groupBy(tickets.priority)
            .orderBy(tickets.priority),
          client
            .select({
              date: sql<string>`to_char(${tickets.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`,
              count: count(),
            })
            .from(tickets)
            .where(gte(tickets.createdAt, new Date(`${days[0]}T00:00:00Z`)))
            .groupBy(sql`1`),
          client
            .select({
              firstResponse: minutesTo(tickets.firstResponseAt),
              resolution: minutesTo(tickets.resolvedAt),
              waiting: sql<number>`count(*) filter (where ${tickets.firstResponseAt} is null and ${tickets.status} <> 'resolved')::int`,
            })
            .from(tickets),
        ]);
      return { byStatus, byCategory, byPriority, created, averages };
    }, 'insights.ticket_analytics');
    if (result.isErr()) return result;

    const { byStatus, byCategory, byPriority, created, averages } =
      result.value;
    const perDay = new Map(created.map((row) => [row.date, row.count]));
    const round = (value: number | null | undefined) =>
      value === null || value === undefined ? null : Math.round(value);

    return ok({
      byStatus,
      byCategory,
      byPriority,
      createdByDay: days.map((date) => ({
        date,
        count: perDay.get(date) ?? 0,
      })),
      avgFirstResponseMinutes: round(averages?.firstResponse),
      avgResolutionMinutes: round(averages?.resolution),
      awaitingFirstResponse: averages?.waiting ?? 0,
    });
  },

  async aiAnalytics(
    now = new Date(),
  ): Promise<Result<AiAnalyticsResponseData, AppError>> {
    const days = recentDays(AI_DAYS, now);
    const since = gte(aiUsage.createdAt, new Date(`${days[0]}T00:00:00Z`));
    const total = (
      column: typeof aiUsage.inputTokens | typeof aiUsage.outputTokens,
    ) => sql<number>`coalesce(sum(${column}), 0)::int`;

    const result = await database.query(async (client) => {
      const [perDay, features, gaps] = await Promise.all([
        client
          .select({
            date: sql<string>`to_char(${aiUsage.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`,
            tokens: sql<number>`sum(${aiUsage.inputTokens} + ${aiUsage.outputTokens})::int`,
          })
          .from(aiUsage)
          .where(since)
          .groupBy(sql`1`),
        client
          .select({
            feature: aiUsage.feature,
            calls: count(),
            free: sql<number>`count(*) filter (where ${aiUsage.inputTokens} = 0 and ${aiUsage.outcome} in ('cache_hit', 'small_talk'))::int`,
            inputTokens: total(aiUsage.inputTokens),
            outputTokens: total(aiUsage.outputTokens),
          })
          .from(aiUsage)
          .where(since)
          .groupBy(aiUsage.feature)
          .orderBy(aiUsage.feature),
        client
          .select()
          .from(kbGaps)
          .orderBy(desc(kbGaps.timesAsked), desc(kbGaps.lastAskedAt))
          .limit(GAP_LIMIT),
      ]);
      return { perDay, features, gaps };
    }, 'insights.ai_analytics');
    if (result.isErr()) return result;

    const perDay = new Map(
      result.value.perDay.map((row) => [row.date, row.tokens]),
    );
    return ok({
      days: days.map((date) => ({ date, tokens: perDay.get(date) ?? 0 })),
      features: result.value.features,
      gaps: result.value.gaps.map((gap) => ({
        question: gap.question,
        timesAsked: gap.timesAsked,
        lastAskedAt: gap.lastAskedAt.toISOString(),
      })),
    });
  },
};
