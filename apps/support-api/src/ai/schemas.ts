import { z } from 'zod';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_SENTIMENTS,
} from '@support-system/contracts';

/** The validator and the schema the model sees are the same definition. */
export function toModelSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema);
  return rest;
}

export const classificationOutputSchema = z.strictObject({
  category: z.enum(TICKET_CATEGORIES),
  priority: z.enum(TICKET_PRIORITIES),
  summary: z
    .string()
    .trim()
    .min(1)
    .max(400)
    .describe('1-2 neutral sentences summarizing the customer issue'),
  suggestedResolution: z
    .string()
    .trim()
    .min(1)
    .max(1200)
    .describe('1-4 short actionable steps for the support agent'),
  // Optional: a triage without it is still worth having.
  sentiment: z.enum(TICKET_SENTIMENTS).optional(),
});

export type ClassificationOutput = z.infer<typeof classificationOutputSchema>;

export const CLASSIFICATION_JSON_SCHEMA = toModelSchema(
  classificationOutputSchema,
);

export const chatOutputSchema = z.strictObject({
  answered: z
    .boolean()
    .describe('True only if the articles or a ticket lookup answer this'),
  answer: z
    .string()
    .trim()
    .max(1200)
    .describe('Short friendly plain-text reply, or empty if unanswered'),
  sourceIds: z
    .array(z.string().trim().min(1).max(200))
    .max(4)
    .describe('Ids of the articles used from <knowledge>'),
  evidence: z
    // Models often quote every step of a list. Extra quotes are harmless: a
    // source still needs one that really appears in it.
    .array(z.string().trim().min(8).max(300))
    .max(12)
    .describe('One phrase copied word for word from each cited article'),
  ticketIds: z
    .array(z.string().trim().max(64))
    .max(4)
    .optional()
    .describe('Ids of the tickets the answer talks about, from a lookup'),
});

export const CHAT_JSON_SCHEMA = toModelSchema(chatOutputSchema);

export const draftOutputSchema = z.strictObject({
  reply: z.string().trim().min(1).max(4000).describe('The full reply text'),
  articleIds: z
    .array(z.string().trim().min(1).max(200))
    .max(8)
    .describe('Ids of the articles whose facts the reply uses, or empty'),
});

export const DRAFT_JSON_SCHEMA = toModelSchema(draftOutputSchema);

export const summaryOutputSchema = z.strictObject({
  summary: z
    .string()
    .trim()
    .min(1)
    .max(900)
    .describe('At most 100 words: problem, what was done, what is pending'),
});

export const SUMMARY_JSON_SCHEMA = toModelSchema(summaryOutputSchema);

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
  'submit_draft',
  '<customer_history>',
  '<guidance>',
  '<style_guide>',
  '<messages>',
  'select_articles',
  '<|',
  '<think>',
  '</think>',
];

const ROLE_PREFIX_LINE_REGEX = /^(?:system|assistant)\s*:/im;

export function stripHtmlTags(text: string): string {
  return text.replace(/<\/?[a-zA-Z][^>]*>/g, '').trim();
}

/** Answers are shown as plain text, where Markdown markers are just noise. */
export function toPlainText(text: string): string {
  return stripHtmlTags(text)
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '');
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

  let cleaned = toPlainText(rawText);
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
