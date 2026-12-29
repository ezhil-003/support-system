import { z } from 'zod';
import {
  isoDateTimeSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common.js';
import {
  ticketCategorySchema,
  ticketPrioritySchema,
  ticketSentimentSchema,
  ticketStatusSchema,
  userRoleSchema,
} from './enums.js';

export const blobAccessSchema = z.enum(['private', 'public']);

export const ticketAttachmentInputSchema = z.strictObject({
  pathname: z.string().trim().min(1).max(255),
  originalName: z.string().trim().min(1).max(255),
});

export const createAttachmentUploadTokenRequestSchema = z.strictObject({
  filename: z.string().trim().min(1, 'Filename is required').max(255),
  mimeType: z.string().trim().min(1, 'Content type is required').max(100),
  sizeBytes: z
    .number()
    .int('File size must be an integer')
    .positive('File cannot be empty'),
});

export const createAttachmentUploadTokenResponseDataSchema = z.strictObject({
  clientToken: z.string().min(1),
  pathname: z.string().min(1).max(255),
  access: blobAccessSchema,
  contentType: z.string().min(1).max(100),
  maxBytes: z.number().int().positive(),
  expiresAt: isoDateTimeSchema,
});

export const createTicketRequestSchema = z.strictObject({
  subject: z
    .string()
    .trim()
    .min(3, 'Subject must be at least 3 characters')
    .max(200, 'Subject must be at most 200 characters'),
  description: z
    .string()
    .trim()
    .min(10, 'Description must be at least 10 characters')
    .max(5000, 'Description must be at most 5000 characters'),
  category: ticketCategorySchema.default('general'),
  priority: ticketPrioritySchema.default('medium'),
  attachment: ticketAttachmentInputSchema.optional(),
});

export const customerUpdateTicketSchema = z
  .strictObject({
    subject: z
      .string()
      .trim()
      .min(3, 'Subject must be at least 3 characters')
      .max(200, 'Subject must be at most 200 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .min(10, 'Description must be at least 10 characters')
      .max(5000, 'Description must be at most 5000 characters')
      .optional(),
  })
  .refine(
    (data) => data.subject !== undefined || data.description !== undefined,
    'At least one field must be provided',
  );

export const agentTicketStatusSchema = z.enum([
  'open',
  'in_progress',
  'resolved',
]);

export const agentUpdateTicketSchema = z
  .strictObject({
    status: agentTicketStatusSchema.optional(),
    priority: ticketPrioritySchema.optional(),
    category: ticketCategorySchema.optional(),
    assignedAgentId: uuidSchema.nullable().optional(),
    /** `version` of the ticket the agent was looking at; stale ones get a 409. */
    expectedVersion: z.number().int().positive().optional(),
  })
  .refine(
    (data) =>
      data.status !== undefined ||
      data.priority !== undefined ||
      data.category !== undefined ||
      data.assignedAgentId !== undefined,
    'At least one field must be provided',
  );

export const listTicketsQuerySchema = paginationQuerySchema.extend({
  status: ticketStatusSchema.optional(),
  priority: ticketPrioritySchema.optional(),
  category: ticketCategorySchema.optional(),
  assignedTo: z
    .union([z.literal('me'), z.literal('unassigned'), uuidSchema])
    .optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['createdAt', 'updatedAt', 'priority']).default('updatedAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export const attachmentParamsSchema = z.strictObject({
  id: uuidSchema,
  attachmentId: uuidSchema,
});

// Response DTO schemas (strict so sensitive or agent-only fields cannot leak)
export const ticketCustomerSummarySchema = z.strictObject({
  id: uuidSchema,
  name: z.string().min(1).max(100),
  email: z.email().optional(),
});

export const ticketAssigneeSummarySchema = z.strictObject({
  id: uuidSchema.optional(),
  name: z.string().min(1).max(100),
});

export const ticketAttachmentDtoSchema = z.strictObject({
  id: uuidSchema,
  originalName: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(100),
  sizeBytes: z.number().int().nonnegative(),
  createdAt: isoDateTimeSchema,
});

export const ticketAiAnalysisDtoSchema = z.strictObject({
  category: ticketCategorySchema,
  priority: ticketPrioritySchema,
  summary: z.string(),
  suggestedResolution: z.string(),
  sentiment: ticketSentimentSchema.nullable().optional(),
  model: z.string(),
  createdAt: isoDateTimeSchema,
});

export const messageSenderDtoSchema = z.strictObject({
  id: uuidSchema,
  name: z.string().min(1).max(100),
  role: userRoleSchema,
});

export const messageDtoSchema = z.strictObject({
  id: uuidSchema,
  message: z.string().min(1).max(5000),
  isInternal: z.boolean().optional(),
  aiAssisted: z.boolean().optional(),
  sender: messageSenderDtoSchema,
  createdAt: isoDateTimeSchema,
});

export const ticketListItemDtoSchema = z.strictObject({
  id: uuidSchema,
  subject: z.string().min(1).max(200),
  descriptionPreview: z.string().max(163),
  category: ticketCategorySchema,
  priority: ticketPrioritySchema,
  status: ticketStatusSchema,
  customer: ticketCustomerSummarySchema,
  assignedAgent: ticketAssigneeSummarySchema.nullable(),
  firstResponseAt: isoDateTimeSchema.nullable().optional(),
  resolvedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export const ticketDetailDtoSchema = z.strictObject({
  id: uuidSchema,
  subject: z.string().min(1).max(200),
  description: z.string().min(1).max(5000),
  category: ticketCategorySchema,
  priority: ticketPrioritySchema,
  status: ticketStatusSchema,
  customer: ticketCustomerSummarySchema,
  assignedAgent: ticketAssigneeSummarySchema.nullable(),
  attachments: z.array(ticketAttachmentDtoSchema),
  aiAnalysis: ticketAiAnalysisDtoSchema.nullable().optional(),
  firstResponseAt: isoDateTimeSchema.nullable().optional(),
  resolvedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  messages: z.array(messageDtoSchema),
  /** Agents only. */
  version: z.number().int().positive().optional(),
});

export const ticketResponseDataSchema = z.strictObject({
  ticket: ticketDetailDtoSchema,
});

export const ticketStatsResponseDataSchema = z.strictObject({
  total: z.number().int().nonnegative(),
  new: z.number().int().nonnegative(),
  open: z.number().int().nonnegative(),
  inProgress: z.number().int().nonnegative(),
  resolved: z.number().int().nonnegative(),
});

export const agentListItemDtoSchema = z.strictObject({
  id: uuidSchema,
  name: z.string().min(1).max(100),
  email: z.email(),
});

export const agentsListResponseDataSchema = z.array(agentListItemDtoSchema);

export type BlobAccess = z.infer<typeof blobAccessSchema>;
export type TicketAttachmentInput = z.infer<typeof ticketAttachmentInputSchema>;
export type CreateAttachmentUploadTokenRequest = z.infer<
  typeof createAttachmentUploadTokenRequestSchema
>;
export type CreateAttachmentUploadTokenResponseData = z.infer<
  typeof createAttachmentUploadTokenResponseDataSchema
>;
export type CreateTicketRequest = z.infer<typeof createTicketRequestSchema>;
export type CustomerUpdateTicketRequest = z.infer<
  typeof customerUpdateTicketSchema
>;
export type AgentUpdateTicketRequest = z.infer<typeof agentUpdateTicketSchema>;
export type ListTicketsQuery = z.infer<typeof listTicketsQuerySchema>;
export type AttachmentParams = z.infer<typeof attachmentParamsSchema>;
export type TicketAttachmentDto = z.infer<typeof ticketAttachmentDtoSchema>;
export type TicketAiAnalysisDto = z.infer<typeof ticketAiAnalysisDtoSchema>;
export type MessageDto = z.infer<typeof messageDtoSchema>;
export type TicketListItemDto = z.infer<typeof ticketListItemDtoSchema>;
export type TicketDetailDto = z.infer<typeof ticketDetailDtoSchema>;
export type TicketStatsResponseData = z.infer<
  typeof ticketStatsResponseDataSchema
>;
export type AgentListItemDto = z.infer<typeof agentListItemDtoSchema>;
