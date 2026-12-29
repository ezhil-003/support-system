import type {
  ChatRequest,
  ChatResponseData,
  ClassifyTicketRequest,
  ClassifyTicketResponseData,
  GenerateResponseData,
  GenerateResponseRequest,
} from '@support-system/contracts';
import { api } from '@/lib/api/client';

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

export async function generateResponse(
  input: GenerateResponseRequest,
): Promise<GenerateResponseData> {
  return (
    await api<GenerateResponseData>('/ai/generate-response', {
      method: 'POST',
      body: input,
      timeout: AI_REQUEST_TIMEOUT_MS,
    })
  ).data;
}

export async function sendChatMessage(
  input: ChatRequest,
): Promise<ChatResponseData> {
  return (
    await api<ChatResponseData>('/ai/chat', {
      method: 'POST',
      body: input,
      timeout: AI_REQUEST_TIMEOUT_MS,
    })
  ).data;
}
