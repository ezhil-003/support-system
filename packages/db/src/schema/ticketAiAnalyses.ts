import type { TicketSentiment } from '@support-system/contracts';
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
  /** Null for analyses made before sentiment was recorded. */
  sentiment: varchar('sentiment', { length: 16 }).$type<TicketSentiment>(),
  model: varchar('model', { length: 100 }).notNull(),
  /** When the ticket text was read. An older read never replaces a newer one. */
  requestedAt: timestamp('requested_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type TicketAiAnalysisRow = typeof ticketAiAnalyses.$inferSelect;
export type NewTicketAiAnalysisRow = typeof ticketAiAnalyses.$inferInsert;
