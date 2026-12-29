import { z } from 'zod';
import {
  ticketStatusSchema,
  uuidSchema,
  type ChatTicketDto,
} from '@support-system/contracts';
import { ticketService } from '@/services/ticket.service.js';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import type { AiTool } from './provider.js';

const LIST_LIMIT = 10;
const MESSAGE_LIMIT = 6;
const MAX_TEXT = 600;

// Models write "None" or "all" to mean "no filter". Rejecting that loses the
// lookup: they repeat the same call and then tell the customer it failed.
const listInput = z.object({
  status: ticketStatusSchema.optional().catch(undefined),
});
const getInput = z.strictObject({ ticketId: uuidSchema });

const shorten = (text: string) =>
  text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}...` : text;

/** What the lookups returned, so the answer can be checked against it. */
export interface TicketLookups {
  tickets: Map<string, ChatTicketDto>;
  /** Everything the model was shown, as text. */
  shown: string[];
  /** The customer has no ticket at all. */
  noTickets: boolean;
}

/**
 * Read-only lookups for the chatbot. The customer comes from the session, never
 * from the model, and the queries are the ones behind the customer's own ticket
 * pages: they return only that customer's tickets and no internal notes.
 */
export function createCustomerTools(customer: AuthenticatedUser): {
  tools: Record<string, AiTool>;
  lookups: TicketLookups;
} {
  if (customer.role !== 'customer') {
    throw new TypeError('Ticket lookups are for customers only');
  }
  const lookups: TicketLookups = {
    tickets: new Map(),
    shown: [],
    noTickets: false,
  };
  const show = <T>(value: T): T => {
    lookups.shown.push(JSON.stringify(value));
    return value;
  };

  return {
    lookups,
    tools: {
      list_my_tickets: {
        description: `List the customer's own tickets, most recently updated first (at most ${LIST_LIMIT}). Optionally only those with one status.`,
        inputSchema: listInput,
        async execute(raw) {
          const { status } = listInput.parse(raw);
          const result = await ticketService.list(customer, {
            page: 1,
            limit: LIST_LIMIT,
            sort: 'updatedAt',
            order: 'desc',
            status,
          });
          if (result.isErr()) return { error: 'Lookup failed' };

          const { items, meta } = result.value;
          if (!status && meta.total === 0) lookups.noTickets = true;
          for (const { id, subject, status: current } of items) {
            lookups.tickets.set(id, { id, subject, status: current });
          }
          return show({
            total: meta.total,
            tickets: items.map((t) => ({
              id: t.id,
              subject: t.subject,
              status: t.status,
              category: t.category,
              agent: t.assignedAgent?.name ?? null,
              opened: t.createdAt.slice(0, 10),
              lastUpdate: t.updatedAt.slice(0, 10),
            })),
          });
        },
      },
      get_my_ticket: {
        description:
          "Read one of the customer's own tickets with its latest messages. Use an id from list_my_tickets.",
        inputSchema: getInput,
        async execute(raw) {
          const { ticketId } = getInput.parse(raw);
          const result = await ticketService.getById(customer, ticketId);
          if (result.isErr()) return { error: 'No such ticket' };

          const { ticket } = result.value;
          lookups.tickets.set(ticket.id, {
            id: ticket.id,
            subject: ticket.subject,
            status: ticket.status,
          });
          return show({
            id: ticket.id,
            subject: ticket.subject,
            description: shorten(ticket.description),
            status: ticket.status,
            agent: ticket.assignedAgent?.name ?? null,
            opened: ticket.createdAt.slice(0, 10),
            resolved: ticket.resolvedAt?.slice(0, 10) ?? null,
            messages: ticket.messages.slice(-MESSAGE_LIMIT).map((m) => ({
              from: m.sender.role,
              date: m.createdAt.slice(0, 10),
              text: shorten(m.message),
            })),
          });
        },
      },
    },
  };
}
