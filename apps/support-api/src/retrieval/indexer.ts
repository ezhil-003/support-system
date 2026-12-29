import { and, eq, inArray, kbChunks, sql, tickets } from '@support-system/db';
import { ok, type AppError, type Result } from '@support-system/result';
import { prepareText } from '@/ai/hygiene.js';
import type { KnowledgeConcept } from '@/knowledge/types.js';
import database from '@/utils/db.js';
import { chunkConcept, embeddingText, hashText } from './chunker.js';
import { defaultEmbedder, type Embedder } from './embedder.js';

const EMBED_BATCH = 32;
const TICKET_BATCH = 50;

/** Makes the article chunks match the bundle. Unchanged ones keep vectors. */
export async function syncArticleIndex(
  concepts: readonly KnowledgeConcept[],
): Promise<Result<{ written: number; removed: number }, AppError>> {
  const wanted = concepts.flatMap((concept) =>
    chunkConcept(concept).map((chunk) => ({ sourceId: concept.id, ...chunk })),
  );

  return database.tx(async (tx) => {
    const existing = await tx
      .select({
        id: kbChunks.id,
        sourceId: kbChunks.sourceId,
        chunkIndex: kbChunks.chunkIndex,
        contentHash: kbChunks.contentHash,
      })
      .from(kbChunks)
      .where(eq(kbChunks.source, 'article'));
    const key = (c: { sourceId: string; chunkIndex: number }) =>
      `${c.sourceId}#${c.chunkIndex}`;
    const stored = new Map(existing.map((row) => [key(row), row]));

    let written = 0;
    for (const chunk of wanted) {
      const current = stored.get(key(chunk));
      stored.delete(key(chunk));
      if (current?.contentHash === chunk.contentHash) continue;
      const values = {
        ...chunk,
        source: 'article' as const,
        embedding: null,
        embeddingModel: null,
        updatedAt: new Date(),
      };
      await tx
        .insert(kbChunks)
        .values(values)
        .onConflictDoUpdate({
          target: [kbChunks.source, kbChunks.sourceId, kbChunks.chunkIndex],
          set: values,
        });
      written += 1;
    }

    const stale = [...stored.values()].map((row) => row.id);
    if (stale.length > 0) {
      await tx.delete(kbChunks).where(inArray(kbChunks.id, stale));
    }
    return { written, removed: stale.length };
  }, 'retrieval.index_articles');
}

/** Greetings and sign-offs carry names and nothing worth retrieving. */
function withoutPleasantries(reply: string): string {
  return reply
    .replace(/^\s*(?:hi|hello|hey|dear)\b[^\n]*\n/i, '')
    .replace(
      /\n\s*(?:best|kind)?\s*(?:regards|wishes|thanks|cheers)\b[\s\S]*$/i,
      '',
    )
    .trim();
}

/**
 * Remembers how resolved tickets were solved, for agents only. Redacted before
 * it is stored. Only public replies are used, never internal notes.
 */
export async function syncResolvedTickets(): Promise<Result<number, AppError>> {
  // Written with aliases: inside a selected subquery Drizzle leaves column
  // names unqualified, and "id" would be ambiguous.
  const lastReply = sql<string>`(
    select m.message from messages m
    join users u on u.id = m.sender_id
    where m.ticket_id = tickets.id
      and m.is_internal = false
      and u.role = 'agent'
    order by m.created_at desc
    limit 1
  )`;

  return database.tx(async (tx) => {
    const due = await tx
      .select({
        id: tickets.id,
        subject: tickets.subject,
        description: tickets.description,
        category: tickets.category,
        reply: lastReply,
      })
      .from(tickets)
      .where(
        and(
          eq(tickets.status, 'resolved'),
          sql`${lastReply} is not null`,
          sql`not exists (
            select 1 from kb_chunks c
            where c.ticket_id = tickets.id and c.updated_at >= tickets.updated_at
          )`,
        ),
      )
      .limit(TICKET_BATCH);

    for (const ticket of due) {
      const title = prepareText(ticket.subject, 200).slice(0, 200);
      const content = [
        `Problem: ${prepareText(ticket.description, 600)}`,
        `Resolution: ${prepareText(withoutPleasantries(ticket.reply), 800)}`,
      ].join('\n');
      const values = {
        source: 'ticket' as const,
        sourceId: ticket.id,
        ticketId: ticket.id,
        chunkIndex: 0,
        title,
        keywords: ticket.category,
        content,
        contentHash: hashText(title, content),
        updatedAt: new Date(),
      };
      // An unchanged ticket keeps its vector.
      await tx
        .insert(kbChunks)
        .values(values)
        .onConflictDoUpdate({
          target: [kbChunks.source, kbChunks.sourceId, kbChunks.chunkIndex],
          set: {
            ...values,
            embedding: sql`case when ${kbChunks.contentHash} = excluded.content_hash then ${kbChunks.embedding} end`,
          },
        });
    }
    return due.length;
  }, 'retrieval.index_tickets');
}

/** Embeds chunks that have no vector for the current model yet. */
export async function embedPending(
  embedder: Embedder | undefined = defaultEmbedder,
): Promise<Result<number, AppError>> {
  if (!embedder) return ok(0);
  let total = 0;
  for (;;) {
    const pending = await database.query(
      (client) =>
        client
          .select({
            id: kbChunks.id,
            title: kbChunks.title,
            keywords: kbChunks.keywords,
            content: kbChunks.content,
            contentHash: kbChunks.contentHash,
          })
          .from(kbChunks)
          .where(
            sql`${kbChunks.embedding} is null or ${kbChunks.embeddingModel} is distinct from ${embedder.model}`,
          )
          .limit(EMBED_BATCH),
      'retrieval.pending',
    );
    if (pending.isErr()) return pending;
    if (pending.value.length === 0) return ok(total);

    const vectors = await embedder.embed(
      pending.value.map(embeddingText),
      'passage',
    );
    if (vectors.isErr()) return vectors;

    const saved = await database.tx(async (tx) => {
      for (const [index, chunk] of pending.value.entries()) {
        await tx
          .update(kbChunks)
          .set({
            embedding: vectors.value[index],
            embeddingModel: embedder.model,
          })
          // The text may have changed while it was being embedded.
          .where(
            and(
              eq(kbChunks.id, chunk.id),
              eq(kbChunks.contentHash, chunk.contentHash),
            ),
          );
      }
    }, 'retrieval.save_embeddings');
    if (saved.isErr()) return saved;
    total += pending.value.length;
  }
}
