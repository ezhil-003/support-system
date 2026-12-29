import { z } from 'zod';
import { isoDateTimeSchema, uuidSchema } from './common.js';
import {
  ticketCategorySchema,
  ticketPrioritySchema,
  ticketSentimentSchema,
  ticketStatusSchema,
} from './enums.js';

export const classifyTicketRequestSchema = z.union([
  z.strictObject({
    ticketId: uuidSchema,
  }),
  z.strictObject({
    subject: z.string().trim().min(3).max(200),
    description: z.string().trim().min(10).max(5000),
  }),
]);

export const generateResponseRequestSchema = z.strictObject({
  ticketId: uuidSchema,
  tone: z.enum(['friendly', 'formal']).optional().default('friendly'),
  instructions: z.string().trim().max(500).optional(),
});

export const chatHistoryEntrySchema = z.strictObject({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000),
});

export const chatRequestSchema = z.strictObject({
  message: z.string().trim().min(1).max(1000),
  history: z.array(chatHistoryEntrySchema).max(10).optional().default([]),
});

export const summarizeTicketRequestSchema = z.strictObject({
  ticketId: uuidSchema,
});

// Strict outgoing response DTO schemas
export const classifyTicketResponseDataSchema = z.strictObject({
  category: ticketCategorySchema,
  priority: ticketPrioritySchema,
  summary: z.string().min(1).max(400).optional(),
  suggestedResolution: z.string().min(1).max(1200).optional(),
  sentiment: ticketSentimentSchema.optional(),
  persisted: z.boolean().optional(),
});

export const generateResponseDataSchema = z.strictObject({
  draft: z.string().min(1).max(2000),
  model: z.string().min(1).max(100),
  usedArticleIds: z.array(z.string().min(1).max(200)),
  /** Statements the agent should check before sending. */
  reviewNotes: z.array(z.string().max(300)).optional(),
  /** Internal guidance the draft followed. */
  guidance: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(200),
        title: z.string().min(1).max(200),
      }),
    )
    .optional(),
  /** Resolved tickets it looked at. */
  similarTickets: z
    .array(
      z.strictObject({
        ticketId: uuidSchema,
        subject: z.string().min(1).max(200),
      }),
    )
    .optional(),
});

export const summarizeTicketResponseDataSchema = z.strictObject({
  summary: z.string().min(1).max(900),
  messageCount: z.number().int().nonnegative(),
  /** 0 means the stored summary was still current and no model was called. */
  newMessages: z.number().int().nonnegative(),
  updatedAt: isoDateTimeSchema,
});

export const chatSourceDtoSchema = z.strictObject({
  id: z.string().min(1).max(200),
  title: z.string().min(1).max(200),
});

/** One of the customer's own tickets that the answer talks about. */
export const chatTicketDtoSchema = z.strictObject({
  id: uuidSchema,
  subject: z.string().min(1).max(200),
  status: ticketStatusSchema,
});

export const chatResponseDataSchema = z.strictObject({
  answered: z.boolean(),
  answer: z.string().min(1).max(1500),
  sources: z.array(chatSourceDtoSchema).max(4),
  tickets: z.array(chatTicketDtoSchema).max(4).optional(),
});

export type ClassifyTicketRequest = z.infer<typeof classifyTicketRequestSchema>;
export type GenerateResponseRequest = z.infer<
  typeof generateResponseRequestSchema
>;
export type SummarizeTicketRequest = z.infer<
  typeof summarizeTicketRequestSchema
>;
export type SummarizeTicketResponseData = z.infer<
  typeof summarizeTicketResponseDataSchema
>;
export type ChatHistoryEntry = z.infer<typeof chatHistoryEntrySchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type ClassifyTicketResponseData = z.infer<
  typeof classifyTicketResponseDataSchema
>;
export type GenerateResponseData = z.infer<typeof generateResponseDataSchema>;
export type ChatSourceDto = z.infer<typeof chatSourceDtoSchema>;
export type ChatTicketDto = z.infer<typeof chatTicketDtoSchema>;
export type ChatResponseData = z.infer<typeof chatResponseDataSchema>;
