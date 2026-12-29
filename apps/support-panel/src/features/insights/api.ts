import type {
  AiAnalyticsResponseData,
  AssigneeSuggestionDto,
  HelpSuggestionsResponseData,
  SimilarTicketDto,
  TicketAnalyticsResponseData,
} from '@support-system/contracts';
import { api } from '@/lib/api/client';

export async function getSimilarTickets(id: string, signal?: AbortSignal) {
  return (await api<SimilarTicketDto[]>(`/tickets/${id}/similar`, { signal }))
    .data;
}

export async function getAssigneeSuggestions(id: string, signal?: AbortSignal) {
  return (
    await api<AssigneeSuggestionDto[]>(`/tickets/${id}/assignee-suggestions`, {
      signal,
    })
  ).data;
}

export async function getTicketAnalytics(signal?: AbortSignal) {
  return (
    await api<TicketAnalyticsResponseData>('/analytics/tickets', { signal })
  ).data;
}

export async function getAiAnalytics(signal?: AbortSignal) {
  return (await api<AiAnalyticsResponseData>('/analytics/ai', { signal })).data;
}

export async function getHelpSuggestions(q: string, signal?: AbortSignal) {
  return (
    await api<HelpSuggestionsResponseData>('/knowledge/suggestions', {
      query: { q },
      signal,
    })
  ).data;
}
