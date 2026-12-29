import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildChatPrompt } from './chat.js';
import { CLASSIFY_SYSTEM_PROMPT } from './classify.js';
import { buildReplySystemPrompt } from './reply.js';

const doc = readFileSync(
  new URL('../../../../../docs/08-ai-integration.md', import.meta.url),
  'utf8',
);

describe('docs/08 shows the prompts that are really sent', () => {
  it.each([
    ['classification', CLASSIFY_SYSTEM_PROMPT],
    ['reply draft', buildReplySystemPrompt('friendly')],
    [
      'chat with ticket lookups',
      buildChatPrompt({
        concepts: [],
        message: 'x',
        history: [],
        canReadTickets: true,
      }).system,
    ],
  ])('%s', (_name, prompt) => {
    expect(doc).toContain(prompt);
  });
});
