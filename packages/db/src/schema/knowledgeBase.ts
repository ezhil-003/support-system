import { pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { ticketCategoryEnum } from './enums.js';

export const knowledgeBase = pgTable('knowledge_base', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: varchar('slug', { length: 200 }).notNull().unique(),
  title: varchar('title', { length: 200 }).notNull(),
  content: text('content').notNull(),
  category: ticketCategoryEnum('category').default('general').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export type KnowledgeBaseRow = typeof knowledgeBase.$inferSelect;
export type NewKnowledgeBaseRow = typeof knowledgeBase.$inferInsert;
