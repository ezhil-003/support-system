import { pgEnum } from 'drizzle-orm/pg-core';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  USER_ROLES,
} from '@support-system/contracts';

export const userRoleEnum = pgEnum('user_role', USER_ROLES);
export const ticketCategoryEnum = pgEnum('ticket_category', TICKET_CATEGORIES);
export const ticketPriorityEnum = pgEnum('ticket_priority', TICKET_PRIORITIES);
export const ticketStatusEnum = pgEnum('ticket_status', TICKET_STATUSES);
export const idempotencyStatusEnum = pgEnum('idempotency_status', [
  'in_progress',
  'completed',
]);
