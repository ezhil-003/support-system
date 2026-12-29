import type {
  AgentListItemDto,
  AgentUpdateTicketRequest,
  CreateAttachmentUploadTokenResponseData,
  CreateMessageRequest,
  CreateMessageResponseData,
  CustomerUpdateTicketRequest,
  TicketAttachmentDto,
  TicketAttachmentInput,
  TicketCategory,
  TicketDetailDto,
  TicketListItemDto,
  TicketPriority,
  TicketStatsResponseData,
  TicketStatus,
} from '@support-system/contracts';
import { api, downloadFile, type ApiResult } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';
import type { WriteAttempt } from '@/lib/retry-safe-write';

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

export async function uploadTicketAttachment(
  file: File,
): Promise<TicketAttachmentInput> {
  const token = (
    await api<CreateAttachmentUploadTokenResponseData>(
      '/tickets/attachments/upload-token',
      {
        method: 'POST',
        body: {
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
        },
      },
    )
  ).data;

  try {
    // Loaded on first use: most visits never attach a file.
    const { put: putBlob } = await import('@vercel/blob/client');
    const blob = await putBlob(token.pathname, file, {
      access: token.access,
      token: token.clientToken,
      contentType: token.contentType,
    });
    return {
      pathname: blob.pathname,
      originalName: file.name,
    };
  } catch {
    throw new ApiError({
      status: 502,
      code: 'EXTERNAL_SERVICE_ERROR',
      message: 'Could not upload the attachment. Please try again.',
    });
  }
}

export async function createTicket(
  input: NewTicketInput,
  attempt: WriteAttempt<TicketAttachmentInput>,
): Promise<TicketDetailDto> {
  // A retry must name the same uploaded file, or the API sees new content.
  if (input.attachment) {
    attempt.state ??= await uploadTicketAttachment(input.attachment);
  }
  const attachment = attempt.state;

  return (
    await api<{ ticket: TicketDetailDto }>('/tickets', {
      method: 'POST',
      body: {
        subject: input.subject,
        description: input.description,
        category: input.category,
        priority: input.priority,
        ...(attachment ? { attachment } : {}),
      },
      idempotencyKey: attempt.key,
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
  idempotencyKey: string,
): Promise<CreateMessageResponseData['message']> {
  return (
    await api<CreateMessageResponseData>(`/tickets/${ticketId}/messages`, {
      method: 'POST',
      body,
      idempotencyKey,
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
