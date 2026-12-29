import {
  queryOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import type {
  AgentListItemDto,
  AgentUpdateTicketRequest,
  CustomerUpdateTicketRequest,
  TicketAttachmentDto,
  TicketAttachmentInput,
  TicketDetailDto,
} from '@support-system/contracts';
import { isApiError, isNotFound } from '@/lib/api/errors';
import { useRetrySafeWrite } from '@/lib/retry-safe-write';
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

/**
 * For route loaders. A missing ticket and someone else's ticket look the same
 * here, as they do in the API, and end on the route's `notFoundComponent`.
 */
export async function loadTicket(
  queryClient: QueryClient,
  id: string,
): Promise<TicketDetailDto> {
  try {
    return await queryClient.ensureQueryData(ticketDetailQuery(id));
  } catch (error) {
    if (isNotFound(error)) throw notFound();
    throw error;
  }
}

function invalidateLists(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: ticketKeys.lists() });
  void queryClient.invalidateQueries({ queryKey: ticketKeys.stats() });
}

export function useCreateTicket() {
  const queryClient = useQueryClient();
  const write = useRetrySafeWrite<TicketAttachmentInput>();
  return useMutation({
    mutationFn: ({ attachment, ...fields }: NewTicketInput) =>
      write.run(
        // JSON turns a File into {}, so name what identifies it.
        [
          fields,
          attachment && [
            attachment.name,
            attachment.size,
            attachment.lastModified,
          ],
        ],
        (attempt) => createTicket({ ...fields, attachment }, attempt),
      ),
    onSuccess: (ticket) => {
      queryClient.setQueryData(ticketKeys.detail(ticket.id), ticket);
      invalidateLists(queryClient);
    },
  });
}

/** Customer edit of their own `new` ticket. */
export function useUpdateTicket(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CustomerUpdateTicketRequest) => updateTicket(id, body),
    // The response is the whole ticket, so there is nothing to fetch again.
    onSuccess: (ticket) => {
      queryClient.setQueryData(ticketKeys.detail(id), ticket);
      invalidateLists(queryClient);
    },
  });
}

type AgentPatch = Omit<AgentUpdateTicketRequest, 'expectedVersion'>;

export function applyAgentPatch(
  ticket: TicketDetailDto,
  { assignedAgentId, ...fields }: AgentPatch,
  agents: AgentListItemDto[] | undefined,
): TicketDetailDto {
  if (assignedAgentId === undefined) return { ...ticket, ...fields };
  const agent = agents?.find(({ id }) => id === assignedAgentId);
  return {
    ...ticket,
    ...fields,
    assignedAgent: agent ? { id: agent.id, name: agent.name } : null,
  };
}

/**
 * Agent changes show at once and roll back if the API refuses them. Each one
 * names the ticket version on screen, so a change made meanwhile by a colleague
 * comes back as a 409 with the latest ticket instead of being overwritten.
 */
export function useAgentUpdateTicket(id: string) {
  const queryClient = useQueryClient();
  const { queryKey } = ticketDetailQuery(id);

  return useMutation({
    // One at a time: the second change needs the version the first one made.
    scope: { id: `ticket-${id}` },
    mutationFn: (patch: AgentPatch) =>
      updateTicket(id, {
        ...patch,
        expectedVersion: queryClient.getQueryData(queryKey)?.version,
      }),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData(queryKey);
      if (previous) {
        const agents = queryClient.getQueryData(agentsQuery().queryKey);
        queryClient.setQueryData(
          queryKey,
          applyAgentPatch(previous, patch, agents),
        );
      }
      return { previous };
    },
    onSuccess: (ticket) => {
      queryClient.setQueryData(queryKey, ticket);
      invalidateLists(queryClient);
    },
    onError: (error, _patch, context) => {
      queryClient.setQueryData(queryKey, context?.previous);
      if (isApiError(error) && error.status === 409) {
        invalidateLists(queryClient);
        return queryClient.invalidateQueries({ queryKey });
      }
    },
  });
}

/** `leave` runs first: the open page must not ask for a ticket that is gone. */
export function useDeleteTicket(id: string, leave: () => Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => deleteTicket(id),
    onSuccess: async () => {
      invalidateLists(queryClient);
      await leave();
      queryClient.removeQueries({ queryKey: ticketKeys.detail(id) });
    },
  });
}

export function useSendMessage(ticketId: string) {
  const queryClient = useQueryClient();
  const write = useRetrySafeWrite();
  const { queryKey } = ticketDetailQuery(ticketId);
  return useMutation({
    mutationFn: (body: {
      message: string;
      isInternal?: boolean;
      aiAssisted?: boolean;
    }) => write.run(body, ({ key }) => postMessage(ticketId, body, key)),
    onSuccess: (message) => {
      queryClient.setQueryData(queryKey, (ticket) =>
        ticket && !ticket.messages.some(({ id }) => id === message.id)
          ? { ...ticket, messages: [...ticket.messages, message] }
          : ticket,
      );
      // A message can also move the status, which only the API decides.
      void queryClient.invalidateQueries({ queryKey });
      invalidateLists(queryClient);
    },
  });
}

export function useDownloadAttachment(ticketId: string) {
  return useMutation({
    mutationFn: (attachment: TicketAttachmentDto) =>
      downloadAttachment(ticketId, attachment),
  });
}
