import { z } from 'zod';
import type { KnowledgeConcept } from '@/knowledge/types.js';
import { escapeArticleBody } from '@/knowledge/context.js';
import { findSimilarTickets } from '@/retrieval/tickets.js';
import type { AiTool } from '../provider.js';
import { refundEligibility, slaStatus } from './business.js';

const loadInput = z.strictObject({ id: z.string().trim().min(1).max(200) });
const noInput = z.strictObject({});
const refundInput = z.strictObject({
  chargeDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe('Date of the charge, YYYY-MM-DD, as stated in the ticket'),
  reason: z.enum(['duplicate', 'after_cancellation', 'other']),
});

const DEFAULT_REFUND_WINDOW_DAYS = 14;

const MAX_SKILLS = 2;

/**
 * The skills a ticket plainly calls for, chosen by their tags. Putting them in
 * the prompt costs less than a lookup round, and a small model often skips one.
 */
export function pickSkills(
  text: string,
  guides: readonly KnowledgeConcept[],
): KnowledgeConcept[] {
  return guides
    .filter(
      (guide) =>
        guide.type === 'Skill' &&
        guide.tags.some((tag) =>
          new RegExp(`\\b${tag.replace(/[^a-z0-9]+/gi, '[ -]?')}`, 'i').test(
            text,
          ),
        ),
    )
    .slice(0, MAX_SKILLS);
}

export interface DraftToolContext {
  /** Fixed by the server: the model never says which ticket it is on. */
  ticket: {
    id: string;
    subject: string;
    description: string;
    category: string;
    createdAt: Date;
    firstResponseAt: Date | null;
  };
  guides: readonly KnowledgeConcept[];
  now?: Date;
}

/**
 * Read-only lookups for drafting a reply. Each is offered only when it can
 * help, because every tool definition is paid for in tokens on every request.
 */
export function createDraftTools(context: DraftToolContext): {
  tools: Record<string, AiTool>;
  /** Guidance the model loaded, to show the agent what the draft followed. */
  loaded: Map<string, KnowledgeConcept>;
  similar: { ticketId: string; subject: string }[];
} {
  const { ticket, guides } = context;
  const now = context.now ?? new Date();
  const loaded = new Map<string, KnowledgeConcept>();
  const similar: { ticketId: string; subject: string }[] = [];

  const tools: Record<string, AiTool> = {
    find_similar_tickets: {
      description:
        'How earlier, resolved tickets like this one were solved. For the approach only.',
      inputSchema: noInput,
      async execute() {
        const found = await findSimilarTickets(ticket);
        if (found.isErr()) return { error: 'Lookup failed' };
        for (const item of found.value) {
          similar.push({ ticketId: item.ticketId, subject: item.subject });
        }
        // No ids: there is nothing the reply could use one for.
        return {
          resolved: found.value.map(({ subject, summary }) => ({
            subject,
            summary: escapeArticleBody(summary),
          })),
        };
      },
    },
  };

  if (guides.length > 0) {
    tools.load_skill = {
      description: 'Read one item listed in <guidance>, by its id.',
      inputSchema: loadInput,
      async execute(raw) {
        const { id } = loadInput.parse(raw);
        const guide = guides.find((c) => c.id === id);
        if (!guide) return { error: 'No such guidance' };
        loaded.set(guide.id, guide);
        return {
          id: guide.id,
          title: guide.title,
          body: escapeArticleBody(guide.body),
        };
      },
    };
  }

  if (ticket.category === 'billing') {
    const policy = guides.find((c) => c.extraFrontmatter.refund_window_days);
    const windowDays = Number(
      policy?.extraFrontmatter.refund_window_days ?? DEFAULT_REFUND_WINDOW_DAYS,
    );
    tools.check_refund_eligibility = {
      description:
        'Whether a charge of a given date qualifies for a refund under the policy.',
      inputSchema: refundInput,
      async execute(raw) {
        const input = refundInput.parse(raw);
        return {
          ...refundEligibility(input.chargeDate, input.reason, windowDays, now),
          forTheAgentOnly:
            'The agent decides. Never tell the customer they qualify, or that anything was checked, approved or paid.',
        };
      },
    };
  }

  if (!ticket.firstResponseAt) {
    tools.get_response_time = {
      description:
        'How long this customer has waited for a first answer, in business hours.',
      inputSchema: noInput,
      async execute() {
        return slaStatus(ticket.createdAt, ticket.firstResponseAt, now);
      },
    };
  }

  return { tools, loaded, similar };
}
