import { pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { ticketCategoryEnum, ticketPriorityEnum } from './enums.js';
import { tickets } from './tickets.js';

export const ticketAiAnalyses = pgTable('ticket_ai_analyses', {
  id: uuid('id').defaultRandom().primaryKey(),
  ticketId: uuid('ticket_id')
    .notNull()
    .unique()
    .references(() => tickets.id, { onDelete: 'cascade' }),
  category: ticketCategoryEnum('category').notNull(),
  priority: ticketPriorityEnum('priority').notNull(),
  summary: text('summary').notNull(),
  suggestedResolution: text('suggested_resolution').notNull(),
  model: varchar('model', { length: 100 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type TicketAiAnalysisRow = typeof ticketAiAnalyses.$inferSelect;
export type NewTicketAiAnalysisRow = typeof ticketAiAnalyses.$inferInsert;
