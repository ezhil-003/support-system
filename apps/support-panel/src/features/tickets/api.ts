import type {
  AgentListItemDto,
  AgentUpdateTicketRequest,
  CreateMessageRequest,
  CreateMessageResponseData,
  CustomerUpdateTicketRequest,
  TicketAttachmentDto,
  TicketCategory,
  TicketDetailDto,
  TicketListItemDto,
  TicketPriority,
  TicketStatsResponseData,
  TicketStatus,
} from '@support-system/contracts';
import { api, downloadFile, type ApiResult } from '@/lib/api/client';

export interface TicketListParams {
  page?: number;
  limit?: number;
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: TicketCategory;
  assignedTo?: string;
  q?: string;
  sort?: 'createdAt' | 'updatedAt' | 'priority';
  order?: 'asc' | 'desc';
}

export interface NewTicketInput {
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  attachment?: File | null;
}

export async function listTickets(
  params: TicketListParams,
  signal?: AbortSignal,
): Promise<ApiResult<TicketListItemDto[]>> {
  return api<TicketListItemDto[]>('/tickets', { query: { ...params }, signal });
}

export async function getTicket(
  id: string,
  signal?: AbortSignal,
): Promise<TicketDetailDto> {
  return (await api<{ ticket: TicketDetailDto }>(`/tickets/${id}`, { signal }))
    .data.ticket;
}

export async function createTicket(
  input: NewTicketInput,
): Promise<TicketDetailDto> {
  const form = new FormData();
  form.append('subject', input.subject);
  form.append('description', input.description);
  form.append('category', input.category);
  form.append('priority', input.priority);
  if (input.attachment) form.append('attachment', input.attachment);
  return (
    await api<{ ticket: TicketDetailDto }>('/tickets', {
      method: 'POST',
      formData: form,
    })
  ).data.ticket;
}

export async function updateTicket(
  id: string,
  body: CustomerUpdateTicketRequest | AgentUpdateTicketRequest,
): Promise<TicketDetailDto> {
  return (
    await api<{ ticket: TicketDetailDto }>(`/tickets/${id}`, {
      method: 'PUT',
      body,
    })
  ).data.ticket;
}

export async function deleteTicket(id: string): Promise<void> {
  await api<void>(`/tickets/${id}`, { method: 'DELETE' });
}

export async function postMessage(
  ticketId: string,
  body: Partial<CreateMessageRequest> & { message: string },
): Promise<CreateMessageResponseData['message']> {
  return (
    await api<CreateMessageResponseData>(`/tickets/${ticketId}/messages`, {
      method: 'POST',
      body,
    })
  ).data.message;
}

export async function getStats(
  signal?: AbortSignal,
): Promise<TicketStatsResponseData> {
  return (await api<TicketStatsResponseData>('/tickets/stats', { signal }))
    .data;
}

export async function listAgents(
  signal?: AbortSignal,
): Promise<AgentListItemDto[]> {
  return (await api<AgentListItemDto[]>('/agents', { signal })).data;
}

export function downloadAttachment(
  ticketId: string,
  attachment: TicketAttachmentDto,
): Promise<void> {
  return downloadFile(
    `/tickets/${ticketId}/attachments/${attachment.id}`,
    attachment.originalName,
  );
}
