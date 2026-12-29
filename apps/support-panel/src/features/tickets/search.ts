import {
  ticketCategorySchema,
  ticketPrioritySchema,
  ticketStatusSchema,
} from '@support-system/contracts';
import { z } from 'zod';
import type { TicketListParams } from './api';

/*
 * The URL is the state of both ticket lists. A value that doesn't parse falls
 * back instead of breaking the page, and defaults are stripped from the address
 * bar by `stripSearchParams`, so every view has exactly one URL.
 */

export const PAGE_SIZES = [10, 25, 50] as const;

const page = z.number().int().min(1).default(1).catch(1);
const q = z.string().trim().max(100).default('').catch('');
const status = ticketStatusSchema.optional().catch(undefined);

export const customerListDefaults = { page: 1, q: '' };

export const customerListSearch = z.object({ page, q, status });

export const agentListDefaults = {
  page: 1,
  limit: 10,
  q: '',
  sort: 'updatedAt',
  order: 'desc',
} as const;

export const agentListSearch = z.object({
  page,
  q,
  status,
  limit: z.literal(PAGE_SIZES).default(10).catch(10),
  priority: ticketPrioritySchema.optional().catch(undefined),
  category: ticketCategorySchema.optional().catch(undefined),
  assignedTo: z
    .union([z.literal('me'), z.literal('unassigned'), z.uuid()])
    .optional()
    .catch(undefined),
  sort: z
    .enum(['createdAt', 'updatedAt', 'priority'])
    .default('updatedAt')
    .catch('updatedAt'),
  order: z.enum(['asc', 'desc']).default('desc').catch('desc'),
});

export type CustomerListSearch = z.output<typeof customerListSearch>;
export type AgentListSearch = z.output<typeof agentListSearch>;

/** The loader and the page both build their query from this, so keys match. */
export function toListParams(
  search: CustomerListSearch | AgentListSearch,
): TicketListParams {
  return { ...search, limit: 'limit' in search ? search.limit : 10 };
}

export function hasFilters(
  search: CustomerListSearch | AgentListSearch,
): boolean {
  return Boolean(
    search.q ||
    search.status ||
    ('sort' in search &&
      (search.priority || search.category || search.assignedTo)),
  );
}
