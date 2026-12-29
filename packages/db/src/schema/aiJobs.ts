import {
  index,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { tickets } from './tickets.js';

/**
 * Classification work waiting to run. A row is written in the same transaction
 * as the ticket, so a restart can never lose it, and removed when done.
 */
export const aiJobs = pgTable(
  'ai_jobs',
  {
    ticketId: uuid('ticket_id')
      .primaryKey()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    attempts: integer('attempts').default(0).notNull(),
    /** Not before this time. Also acts as the lease while a worker runs it. */
    runAfter: timestamp('run_after', { withTimezone: true })
      .defaultNow()
      .notNull(),
    /** Changes on every claim and re-queue, so a stale worker can't finish it. */
    claimId: uuid('claim_id'),
    /** Request that queued it, so its log events can be joined to that request. */
    requestId: varchar('request_id', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('ai_jobs_run_after_idx').on(table.runAfter)],
);

export type AiJobRow = typeof aiJobs.$inferSelect;
