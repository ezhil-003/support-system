import { z } from 'zod';
import { uuidSchema } from './common.js';
import { ticketCategorySchema, ticketPrioritySchema } from './enums.js';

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

// Strict outgoing response DTO schemas
export const classifyTicketResponseDataSchema = z.strictObject({
  category: ticketCategorySchema,
  priority: ticketPrioritySchema,
  summary: z.string().min(1).max(400).optional(),
  suggestedResolution: z.string().min(1).max(1200).optional(),
  persisted: z.boolean().optional(),
});

export const generateResponseDataSchema = z.strictObject({
  draft: z.string().min(1).max(2000),
  model: z.string().min(1).max(100),
  usedArticleIds: z.array(z.string().min(1).max(200)),
});

export const chatSourceDtoSchema = z.strictObject({
  id: z.string().min(1).max(200),
  title: z.string().min(1).max(200),
});

export const chatResponseDataSchema = z.strictObject({
  answered: z.boolean(),
  answer: z.string().min(1).max(1500),
  sources: z.array(chatSourceDtoSchema).max(4),
});

export type ClassifyTicketRequest = z.infer<typeof classifyTicketRequestSchema>;
export type GenerateResponseRequest = z.infer<
  typeof generateResponseRequestSchema
>;
export type ChatHistoryEntry = z.infer<typeof chatHistoryEntrySchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type ClassifyTicketResponseData = z.infer<
  typeof classifyTicketResponseDataSchema
>;
export type GenerateResponseData = z.infer<typeof generateResponseDataSchema>;
export type ChatSourceDto = z.infer<typeof chatSourceDtoSchema>;
export type ChatResponseData = z.infer<typeof chatResponseDataSchema>;
