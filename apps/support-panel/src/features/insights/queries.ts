import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import {
  getAiAnalytics,
  getAssigneeSuggestions,
  getHelpSuggestions,
  getSimilarTickets,
  getTicketAnalytics,
} from './api';

export const similarTicketsQuery = (ticketId: string) =>
  queryOptions({
    queryKey: ['insights', 'similar', ticketId] as const,
    queryFn: ({ signal }) => getSimilarTickets(ticketId, signal),
  });

export const assigneeSuggestionsQuery = (ticketId: string) =>
  queryOptions({
    queryKey: ['insights', 'assignees', ticketId] as const,
    queryFn: ({ signal }) => getAssigneeSuggestions(ticketId, signal),
  });

export const ticketAnalyticsQuery = () =>
  queryOptions({
    queryKey: ['insights', 'tickets'] as const,
    queryFn: ({ signal }) => getTicketAnalytics(signal),
  });

export const aiAnalyticsQuery = () =>
  queryOptions({
    queryKey: ['insights', 'ai'] as const,
    queryFn: ({ signal }) => getAiAnalytics(signal),
  });

export const helpSuggestionsQuery = (q: string) =>
  queryOptions({
    queryKey: ['insights', 'help', q] as const,
    queryFn: ({ signal }) => getHelpSuggestions(q, signal),
    enabled: q.length >= 3,
    // The list shouldn't blink away while the next words are being typed.
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
