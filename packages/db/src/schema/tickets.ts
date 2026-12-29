import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import {
  ticketCategoryEnum,
  ticketPriorityEnum,
  ticketStatusEnum,
} from './enums.js';
import { users } from './users.js';

export const tickets = pgTable(
  'tickets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    assignedAgentId: uuid('assigned_agent_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    subject: varchar('subject', { length: 200 }).notNull(),
    description: text('description').notNull(),
    category: ticketCategoryEnum('category').default('general').notNull(),
    priority: ticketPriorityEnum('priority').default('medium').notNull(),
    status: ticketStatusEnum('status').default('new').notNull(),
    /** Bumped when agent-editable fields change; guards against lost updates. */
    version: integer('version').default(1).notNull(),
    firstResponseAt: timestamp('first_response_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    // Each list index ends in the sort columns, so Postgres reads one page of
    // rows in order instead of sorting the whole table.
    index('tickets_customer_updated_idx').on(
      table.customerId,
      table.updatedAt,
      table.id,
    ),
    index('tickets_assigned_updated_idx').on(
      table.assignedAgentId,
      table.updatedAt,
      table.id,
    ),
    index('tickets_status_updated_idx').on(
      table.status,
      table.updatedAt,
      table.id,
    ),
    index('tickets_priority_updated_idx').on(
      table.priority,
      table.updatedAt,
      table.id,
    ),
    index('tickets_updated_idx').on(table.updatedAt, table.id),
    index('tickets_created_idx').on(table.createdAt, table.id),
    // Trigram index: the only kind that serves ILIKE '%text%'.
    index('tickets_text_trgm_idx').using(
      'gin',
      sql`${table.subject} gin_trgm_ops`,
      sql`${table.description} gin_trgm_ops`,
    ),
  ],
);

export type TicketRow = typeof tickets.$inferSelect;
export type NewTicketRow = typeof tickets.$inferInsert;
