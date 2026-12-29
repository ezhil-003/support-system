import { z } from 'zod';
import { messageDtoSchema } from './tickets.js';

export const createMessageRequestSchema = z.strictObject({
  message: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(5000, 'Message must be at most 5000 characters'),
  isInternal: z.boolean().optional().default(false),
  aiAssisted: z.boolean().optional().default(false),
});

export const createMessageResponseDataSchema = z.strictObject({
  message: messageDtoSchema,
});

export type CreateMessageRequest = z.infer<typeof createMessageRequestSchema>;
export type CreateMessageResponseData = z.infer<
  typeof createMessageResponseDataSchema
>;
