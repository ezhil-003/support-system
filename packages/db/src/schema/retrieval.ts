import { sql, type SQL } from 'drizzle-orm';
import {
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  vector,
} from 'drizzle-orm/pg-core';
import { tickets } from './tickets.js';

/** Fixed by the column type: changing it needs a migration and a re-index. */
export const EMBEDDING_DIMENSIONS = 1024;

const tsvector = customType<{ data: string }>({
  dataType: () => 'tsvector',
});

/**
 * Searchable pieces of help articles and resolved tickets. A derived index: it
 * can be emptied and rebuilt at any time.
 */
export const kbChunks = pgTable(
  'kb_chunks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    source: varchar('source', { length: 16 })
      .$type<'article' | 'ticket'>()
      .notNull(),
    /** Concept id for an article, ticket id for a ticket. */
    sourceId: varchar('source_id', { length: 200 }).notNull(),
    chunkIndex: integer('chunk_index').default(0).notNull(),
    /** Set for tickets, so deleting one removes its chunk. */
    ticketId: uuid('ticket_id').references(() => tickets.id, {
      onDelete: 'cascade',
    }),
    title: varchar('title', { length: 200 }).notNull(),
    /** Description and tags: searched with more weight than the body. */
    keywords: text('keywords').default('').notNull(),
    content: text('content').notNull(),
    contentHash: varchar('content_hash', { length: 64 }).notNull(),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),
    embeddingModel: varchar('embedding_model', { length: 100 }),
    searchText: tsvector('search_text').generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', ${kbChunks.title}), 'A') || setweight(to_tsvector('english', ${kbChunks.keywords}), 'B') || setweight(to_tsvector('english', ${kbChunks.content}), 'C')`,
    ),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('kb_chunks_source_idx').on(
      table.source,
      table.sourceId,
      table.chunkIndex,
    ),
    index('kb_chunks_search_idx').using('gin', table.searchText),
    index('kb_chunks_embedding_idx').using(
      'hnsw',
      table.embedding.op('vector_cosine_ops'),
    ),
  ],
);

/**
 * Validated chatbot answers that depend only on the help articles. The question
 * itself is not stored, only its hash and embedding.
 */
export const answerCache = pgTable(
  'answer_cache',
  {
    /** Changes whenever an article does, which retires every old answer. */
    bundleHash: varchar('bundle_hash', { length: 64 }).notNull(),
    questionHash: varchar('question_hash', { length: 64 }).notNull(),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),
    response: jsonb('response').notNull(),
    hits: integer('hits').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.bundleHash, table.questionHash] }),
    index('answer_cache_embedding_idx').using(
      'hnsw',
      table.embedding.op('vector_cosine_ops'),
    ),
  ],
);

/** Questions the chatbot could not answer: the list of articles to write. */
export const kbGaps = pgTable(
  'kb_gaps',
  {
    questionHash: varchar('question_hash', { length: 64 }).primaryKey(),
    /** Redacted before it is stored. */
    question: varchar('question', { length: 300 }).notNull(),
    timesAsked: integer('times_asked').default(1).notNull(),
    lastAskedAt: timestamp('last_asked_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('kb_gaps_asked_idx').on(table.timesAsked)],
);

export type KbChunkRow = typeof kbChunks.$inferSelect;
