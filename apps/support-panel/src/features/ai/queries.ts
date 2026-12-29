import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ClassifyTicketRequest } from '@support-system/contracts';
import { ticketKeys } from '@/features/tickets/queries';
import { ApiError } from '@/lib/api/errors';
import {
  classifyTicket,
  generateResponse,
  sendChatMessage,
  summarizeTicket,
  type OnStage,
} from './api';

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

const STAGE_LABEL: Record<string, string> = {
  searching: 'Searching the help articles…',
  looking_up: 'Looking something up…',
  writing: 'Writing…',
  checking: 'Checking the sources…',
};

/** A mutation whose server reports the step it is on. */
function useStagedMutation<TInput, TData>(
  run: (input: TInput, onStage: OnStage) => Promise<TData>,
) {
  const [stage, setStage] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (input: TInput) => {
      setStage(null);
      return run(input, setStage);
    },
  });
  return { ...mutation, stageLabel: stage ? STAGE_LABEL[stage] : undefined };
}

export function useGenerateResponse() {
  return useStagedMutation(generateResponse);
}

export function useAiChat() {
  return useStagedMutation(sendChatMessage);
}

export function useSummarizeTicket() {
  return useMutation({ mutationFn: summarizeTicket });
}
