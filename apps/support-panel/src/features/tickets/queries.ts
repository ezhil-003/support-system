import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  AgentUpdateTicketRequest,
  CustomerUpdateTicketRequest,
} from '@support-system/contracts';
import type { TicketAttachmentDto } from '@support-system/contracts';
import {
  createTicket,
  deleteTicket,
  downloadAttachment,
  getStats,
  getTicket,
  listAgents,
  listTickets,
  postMessage,
  updateTicket,
  type NewTicketInput,
  type TicketListParams,
} from './api';

export const ticketKeys = {
  all: ['tickets'] as const,
  lists: () => ['tickets', 'list'] as const,
  list: (params: TicketListParams) => ['tickets', 'list', params] as const,
  detail: (id: string) => ['tickets', 'detail', id] as const,
  stats: () => ['tickets', 'stats'] as const,
  agents: () => ['agents', 'list'] as const,
};

export const ticketListQuery = (params: TicketListParams) =>
  queryOptions({
    queryKey: ticketKeys.list(params),
    queryFn: ({ signal }) => listTickets(params, signal),
    placeholderData: keepPreviousData,
  });

export const ticketDetailQuery = (id: string) =>
  queryOptions({
    queryKey: ticketKeys.detail(id),
    queryFn: ({ signal }) => getTicket(id, signal),
  });

export const statsQuery = () =>
  queryOptions({
    queryKey: ticketKeys.stats(),
    queryFn: ({ signal }) => getStats(signal),
  });

export const agentsQuery = () =>
  queryOptions({
    queryKey: ticketKeys.agents(),
    queryFn: ({ signal }) => listAgents(signal),
    staleTime: 5 * 60_000,
  });

/** After any write: refresh lists + stats, and the detail when we know it. */
function useInvalidateTickets() {
  const queryClient = useQueryClient();
  return (id?: string) => {
    void queryClient.invalidateQueries({ queryKey: ticketKeys.lists() });
    void queryClient.invalidateQueries({ queryKey: ticketKeys.stats() });
    if (id) {
      void queryClient.invalidateQueries({ queryKey: ticketKeys.detail(id) });
    }
  };
}

export function useCreateTicket() {
  const invalidate = useInvalidateTickets();
  return useMutation({
    mutationFn: (input: NewTicketInput) => createTicket(input),
    onSuccess: () => invalidate(),
  });
}

export function useUpdateTicket(id: string) {
  const invalidate = useInvalidateTickets();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      body: CustomerUpdateTicketRequest | AgentUpdateTicketRequest,
    ) => updateTicket(id, body),
    onSuccess: (ticket) => {
      queryClient.setQueryData(ticketKeys.detail(id), ticket);
      invalidate(id);
    },
  });
}

export function useDeleteTicket(id: string) {
  const invalidate = useInvalidateTickets();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => deleteTicket(id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ticketKeys.detail(id) });
      invalidate();
    },
  });
}

export function useSendMessage(ticketId: string) {
  const invalidate = useInvalidateTickets();
  return useMutation({
    mutationFn: (body: {
      message: string;
      isInternal?: boolean;
      aiAssisted?: boolean;
    }) => postMessage(ticketId, body),
    onSuccess: () => invalidate(ticketId),
  });
}

export function useDownloadAttachment(ticketId: string) {
  return useMutation({
    mutationFn: (attachment: TicketAttachmentDto) =>
      downloadAttachment(ticketId, attachment),
  });
}
