import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  ChatRequest,
  ClassifyTicketRequest,
  GenerateResponseRequest,
} from '@support-system/contracts';
import { ticketKeys } from '@/features/tickets/queries';
import { ApiError } from '@/lib/api/errors';
import { classifyTicket, generateResponse, sendChatMessage } from './api';

export function formatAiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'RATE_LIMITED') {
      return error.retryAfterSeconds
        ? `Too many AI requests — try again in ${error.retryAfterSeconds} seconds.`
        : 'Too many AI requests — please wait a moment and try again.';
    }
    if (error.code === 'EXTERNAL_SERVICE_ERROR') {
      return 'The AI assistant is unavailable right now. You can still continue manually.';
    }
    if (error.status === 0) {
      return "Can't reach the server. Check your connection and try again.";
    }
    if (error.status >= 400 && error.status < 500) {
      return error.message;
    }
  }
  return 'The AI assistant is unavailable right now. Please try again.';
}

export function useClassifyTicket(ticketIdToInvalidate?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ClassifyTicketRequest) => classifyTicket(input),
    onSuccess: () => {
      if (ticketIdToInvalidate) {
        void queryClient.invalidateQueries({
          queryKey: ticketKeys.detail(ticketIdToInvalidate),
        });
      }
    },
  });
}

export function useGenerateResponse() {
  return useMutation({
    mutationFn: (input: GenerateResponseRequest) => generateResponse(input),
  });
}

export function useAiChat() {
  return useMutation({
    mutationFn: (input: ChatRequest) => sendChatMessage(input),
  });
}
