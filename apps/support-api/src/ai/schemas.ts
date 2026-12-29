import { z } from 'zod';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
} from '@support-system/contracts';

export const classificationOutputSchema = z.strictObject({
  category: z.enum(TICKET_CATEGORIES),
  priority: z.enum(TICKET_PRIORITIES),
  summary: z.string().trim().min(1).max(400),
  suggestedResolution: z.string().trim().min(1).max(1200),
});

export type ClassificationOutput = z.infer<typeof classificationOutputSchema>;

export const CLASSIFICATION_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    category: {
      type: 'string',
      enum: [...TICKET_CATEGORIES],
      description: 'Ticket category',
    },
    priority: {
      type: 'string',
      enum: [...TICKET_PRIORITIES],
      description: 'Ticket priority',
    },
    summary: {
      type: 'string',
      maxLength: 400,
      description: '1-2 neutral sentences summarizing the customer issue',
    },
    suggestedResolution: {
      type: 'string',
      maxLength: 1200,
      description: '1-4 short actionable steps for the support agent',
    },
  },
  required: ['category', 'priority', 'summary', 'suggestedResolution'],
};

export const chatOutputSchema = z.strictObject({
  answered: z.boolean(),
  answer: z.string().trim().max(1200),
  sourceIds: z.array(z.string().trim().min(1).max(200)).max(4),
  evidence: z.array(z.string().trim().min(8).max(300)).max(4),
});

export type ChatOutput = z.infer<typeof chatOutputSchema>;

export const CHAT_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    answered: {
      type: 'boolean',
      description:
        'True only if the provided knowledge articles answer the question',
    },
    answer: {
      type: 'string',
      maxLength: 1200,
      description:
        'Short friendly plain-text reply, or empty string if unanswered',
    },
    sourceIds: {
      type: 'array',
      items: { type: 'string' },
      maxItems: 4,
      description: 'IDs of the articles used from <knowledge>',
    },
    evidence: {
      type: 'array',
      items: { type: 'string' },
      maxItems: 4,
      description:
        '1-3 verbatim phrases copied word for word from cited articles',
    },
  },
  required: ['answered', 'answer', 'sourceIds', 'evidence'],
};

const PROMPT_LEAK_MARKERS = [
  '<thread>',
  '</thread>',
  '<ticket>',
  '</ticket>',
  '<knowledge>',
  '</knowledge>',
  '<agent_instructions>',
  'submit_classification',
  'submit_answer',
  'select_articles',
  '<|',
  '<think>',
  '</think>',
];

const ROLE_PREFIX_LINE_REGEX = /^(?:system|assistant)\s*:/im;

export function stripHtmlTags(text: string): string {
  return text.replace(/<\/?[a-zA-Z][^>]*>/g, '').trim();
}

export function validateAndSanitizeDraft(
  rawText: string,
): { ok: true; draft: string } | { ok: false; reason: string } {
  const lower = rawText.toLowerCase();
  for (const marker of PROMPT_LEAK_MARKERS) {
    if (lower.includes(marker)) {
      return {
        ok: false,
        reason: `Draft contains prompt leak marker "${marker}"`,
      };
    }
  }

  if (ROLE_PREFIX_LINE_REGEX.test(rawText)) {
    return {
      ok: false,
      reason: 'Draft contains role prefix marker (System:/Assistant:)',
    };
  }

  let cleaned = stripHtmlTags(rawText);
  if (cleaned.length === 0) {
    return { ok: false, reason: 'Draft is empty' };
  }

  if (cleaned.length > 2000) {
    const truncated = cleaned.slice(0, 2000);
    const lastBoundary = Math.max(
      truncated.lastIndexOf('.'),
      truncated.lastIndexOf('!'),
      truncated.lastIndexOf('?'),
      truncated.lastIndexOf('\n'),
    );
    if (lastBoundary < 200) {
      return {
        ok: false,
        reason: 'Draft exceeds 2000 characters without sentence boundary',
      };
    }
    cleaned = truncated.slice(0, lastBoundary + 1).trim();
  }

  return { ok: true, draft: cleaned };
}
