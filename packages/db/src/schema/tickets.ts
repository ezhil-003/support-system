import {
  index,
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
    index('tickets_customer_created_idx').on(table.customerId, table.createdAt),
    index('tickets_assigned_agent_idx').on(table.assignedAgentId),
    index('tickets_status_idx').on(table.status),
    index('tickets_created_at_idx').on(table.createdAt),
  ],
);

export type TicketRow = typeof tickets.$inferSelect;
export type NewTicketRow = typeof tickets.$inferInsert;
