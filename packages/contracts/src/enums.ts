import { z } from 'zod';

export const USER_ROLES = ['customer', 'agent'] as const;
export const TICKET_CATEGORIES = [
  'technical',
  'billing',
  'account',
  'general',
] as const;
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const TICKET_STATUSES = [
  'new',
  'open',
  'in_progress',
  'resolved',
] as const;

export const userRoleSchema = z.enum(USER_ROLES);
export const ticketCategorySchema = z.enum(TICKET_CATEGORIES);
export const ticketPrioritySchema = z.enum(TICKET_PRIORITIES);
export const ticketStatusSchema = z.enum(TICKET_STATUSES);

export type UserRole = (typeof USER_ROLES)[number];
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_SENTIMENTS = [
  'positive',
  'neutral',
  'negative',
  'frustrated',
] as const;
export const ticketSentimentSchema = z.enum(TICKET_SENTIMENTS);
export type TicketSentiment = z.infer<typeof ticketSentimentSchema>;
