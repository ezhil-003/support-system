import { inArray, kbChunks, sql, tickets } from '@support-system/db';
import { ok, type AppError, type Result } from '@support-system/result';
import { prepareText } from '@/ai/hygiene.js';
import database from '@/utils/db.js';
import type { Embedder } from './embedder.js';
import { searchChunks } from './search.js';

export interface SimilarTicket {
  ticketId: string;
  subject: string;
  summary: string;
  resolvedAt: Date | null;
}

/**
 * Resolved tickets that resemble this one. Agent use only: the text comes from
 * other customers' tickets, redacted when it was indexed.
 */
export async function findSimilarTickets(
  ticket: { id: string; subject: string; description: string },
  limit = 3,
  embedder?: Embedder | null,
): Promise<Result<SimilarTicket[], AppError>> {
  if (!database.isConnected()) return ok([]);

  // Only the start of the description: a long one dilutes the word coverage.
  const question = prepareText(
    `${ticket.subject}\n${ticket.description.slice(0, 200)}`,
    400,
  );
  const found = await searchChunks(question, {
    source: 'ticket',
    limit,
    embedder,
    // Reopened tickets are not solved ones.
    where: sql`${kbChunks.ticketId} <> ${ticket.id} and exists (
      select 1 from ${tickets}
      where ${tickets.id} = ${kbChunks.ticketId} and ${tickets.status} = 'resolved'
    )`,
  });
  if (found.isErr()) return found;
  const ids = found.value.hits.map((hit) => hit.sourceId);
  if (ids.length === 0) return ok([]);

  const rows = await database.query(
    (client) =>
      client
        .select({
          sourceId: kbChunks.sourceId,
          title: kbChunks.title,
          content: kbChunks.content,
          resolvedAt: tickets.resolvedAt,
        })
        .from(kbChunks)
        .innerJoin(tickets, sql`${tickets.id} = ${kbChunks.ticketId}`)
        .where(inArray(kbChunks.sourceId, ids)),
    'retrieval.similar_tickets',
  );
  if (rows.isErr()) return rows;

  const byId = new Map(rows.value.map((row) => [row.sourceId, row]));
  return ok(
    ids.flatMap((id) => {
      const row = byId.get(id);
      return row
        ? {
            ticketId: id,
            subject: row.title,
            summary: row.content,
            resolvedAt: row.resolvedAt,
          }
        : [];
    }),
  );
}
