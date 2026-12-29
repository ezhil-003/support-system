import {
  boolean,
  index,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';

/** One row per AI feature call. Counts only: never prompts or answers. */
export const aiUsage = pgTable(
  'ai_usage',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    feature: varchar('feature', { length: 32 }).notNull(),
    model: varchar('model', { length: 100 }).notNull(),
    /** Who asked. Null for background work. */
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    inputTokens: integer('input_tokens').default(0).notNull(),
    outputTokens: integer('output_tokens').default(0).notNull(),
    latencyMs: integer('latency_ms').default(0).notNull(),
    outcome: varchar('outcome', { length: 32 }).notNull(),
    /** Answered without calling the model. */
    cached: boolean('cached').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('ai_usage_created_idx').on(table.createdAt),
    index('ai_usage_user_created_idx').on(table.userId, table.createdAt),
  ],
);

export type AiUsageRow = typeof aiUsage.$inferSelect;
export type NewAiUsageRow = typeof aiUsage.$inferInsert;
