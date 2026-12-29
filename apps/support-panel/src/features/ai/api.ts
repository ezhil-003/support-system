import type {
  ChatRequest,
  ChatResponseData,
  ClassifyTicketRequest,
  ClassifyTicketResponseData,
  GenerateResponseData,
  GenerateResponseRequest,
  SummarizeTicketRequest,
  SummarizeTicketResponseData,
} from '@support-system/contracts';
import { api, apiStream } from '@/lib/api/client';

const AI_REQUEST_TIMEOUT_MS = 60_000;

export async function classifyTicket(
  input: ClassifyTicketRequest,
): Promise<ClassifyTicketResponseData> {
  return (
    await api<ClassifyTicketResponseData>('/ai/classify-ticket', {
      method: 'POST',
      body: input,
      timeout: AI_REQUEST_TIMEOUT_MS,
    })
  ).data;
}

export type OnStage = (stage: string) => void;

export function generateResponse(
  input: GenerateResponseRequest,
  onStage?: OnStage,
): Promise<GenerateResponseData> {
  return apiStream<GenerateResponseData>('/ai/generate-response', {
    body: input,
    timeout: AI_REQUEST_TIMEOUT_MS,
    onStage,
  });
}

export function sendChatMessage(
  input: ChatRequest,
  onStage?: OnStage,
): Promise<ChatResponseData> {
  return apiStream<ChatResponseData>('/ai/chat', {
    body: input,
    timeout: AI_REQUEST_TIMEOUT_MS,
    onStage,
  });
}

export async function summarizeTicket(
  input: SummarizeTicketRequest,
): Promise<SummarizeTicketResponseData> {
  return (
    await api<SummarizeTicketResponseData>('/ai/summarize-ticket', {
      method: 'POST',
      body: input,
      timeout: AI_REQUEST_TIMEOUT_MS,
    })
  ).data;
}
