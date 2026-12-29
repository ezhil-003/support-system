import { z } from 'zod';
import { isoDateTimeSchema, uuidSchema } from './common.js';
import {
  ticketCategorySchema,
  ticketPrioritySchema,
  ticketStatusSchema,
} from './enums.js';

export const similarTicketDtoSchema = z.strictObject({
  ticketId: uuidSchema,
  subject: z.string().min(1).max(200),
  /** Redacted problem and resolution. */
  summary: z.string().max(2000),
  resolvedAt: isoDateTimeSchema.nullable(),
});
export const similarTicketsResponseDataSchema = z.array(similarTicketDtoSchema);

export const assigneeSuggestionDtoSchema = z.strictObject({
  id: uuidSchema,
  name: z.string().min(1).max(100),
  openTickets: z.number().int().nonnegative(),
  resolvedInCategory: z.number().int().nonnegative(),
});
export const assigneeSuggestionsResponseDataSchema = z.array(
  assigneeSuggestionDtoSchema,
);

const count = z.number().int().nonnegative();

export const ticketAnalyticsResponseDataSchema = z.strictObject({
  byStatus: z.array(z.strictObject({ status: ticketStatusSchema, count })),
  byCategory: z.array(
    z.strictObject({ category: ticketCategorySchema, count }),
  ),
  byPriority: z.array(
    z.strictObject({ priority: ticketPrioritySchema, count }),
  ),
  /** One entry per day, oldest first, days without tickets included. */
  createdByDay: z.array(z.strictObject({ date: z.iso.date(), count })),
  /** Null until a ticket has had a first response or been resolved. */
  avgFirstResponseMinutes: z.number().nonnegative().nullable(),
  avgResolutionMinutes: z.number().nonnegative().nullable(),
  awaitingFirstResponse: count,
});

export const aiAnalyticsResponseDataSchema = z.strictObject({
  days: z.array(z.strictObject({ date: z.iso.date(), tokens: count })),
  features: z.array(
    z.strictObject({
      feature: z.string().max(32),
      calls: count,
      /** Answered without a model call. */
      free: count,
      inputTokens: count,
      outputTokens: count,
    }),
  ),
  /** Questions the help articles could not answer. */
  gaps: z.array(
    z.strictObject({
      question: z.string().max(300),
      timesAsked: z.number().int().positive(),
      lastAskedAt: isoDateTimeSchema,
    }),
  ),
});

export const helpSuggestionsQuerySchema = z.strictObject({
  q: z.string().trim().min(3).max(200),
});

export const helpSuggestionsResponseDataSchema = z.array(
  z.strictObject({
    id: z.string().max(200),
    title: z.string().max(200),
    description: z.string().max(500),
    body: z.string().max(5000),
  }),
);

export type SimilarTicketDto = z.infer<typeof similarTicketDtoSchema>;
export type AssigneeSuggestionDto = z.infer<typeof assigneeSuggestionDtoSchema>;
export type TicketAnalyticsResponseData = z.infer<
  typeof ticketAnalyticsResponseDataSchema
>;
export type AiAnalyticsResponseData = z.infer<
  typeof aiAnalyticsResponseDataSchema
>;
export type HelpSuggestionsResponseData = z.infer<
  typeof helpSuggestionsResponseDataSchema
>;
