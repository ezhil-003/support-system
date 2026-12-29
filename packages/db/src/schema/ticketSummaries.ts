import {
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { tickets } from './tickets.js';

/**
 * The running summary of a conversation. Only messages newer than
 * `summarizedThrough` are sent to the model next time.
 */
export const ticketSummaries = pgTable('ticket_summaries', {
  ticketId: uuid('ticket_id')
    .primaryKey()
    .references(() => tickets.id, { onDelete: 'cascade' }),
  summary: text('summary').notNull(),
  summarizedThrough: timestamp('summarized_through', {
    withTimezone: true,
    precision: 6,
    mode: 'string',
  }),
  messageCount: integer('message_count').default(0).notNull(),
  model: varchar('model', { length: 100 }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type TicketSummaryRow = typeof ticketSummaries.$inferSelect;
