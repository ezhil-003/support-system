import { z } from 'zod';
import type { KnowledgeService } from '@/knowledge/knowledge.service.js';
import type { KnowledgeConcept } from '@/knowledge/types.js';
import { escapeArticleBody } from '@/knowledge/context.js';
import type { AiTool } from '../provider.js';

const searchInput = z.strictObject({
  query: z.string().trim().min(2).max(200),
});
const readInput = z.strictObject({ id: z.string().trim().min(1).max(200) });

const MAX_BODY = 2500;

/**
 * Lets the model look further when the articles in its prompt don't answer.
 * It sees customer-facing articles only, and what it read is remembered so
 * that a quote from it can be verified.
 */
export function createArticleTools(knowledge: KnowledgeService): {
  tools: Record<string, AiTool>;
  read: Map<string, KnowledgeConcept>;
} {
  const read = new Map<string, KnowledgeConcept>();

  return {
    read,
    tools: {
      search_help_articles: {
        description:
          'Search the help articles with other words. Returns ids and one-line descriptions; read one with read_article.',
        inputSchema: searchInput,
        async execute(raw) {
          const { query } = searchInput.parse(raw);
          const found = await knowledge.search(query, 4);
          if (found.isErr() || found.value === null) {
            return { error: 'Search is unavailable' };
          }
          return {
            articles: found.value.map(({ id, title, description }) => ({
              id,
              title,
              description,
            })),
          };
        },
      },
      read_article: {
        description: 'Read one help article in full, by its id.',
        inputSchema: readInput,
        async execute(raw) {
          const { id } = readInput.parse(raw);
          const concept = knowledge
            .getActiveConcepts()
            .find((c) => c.id === id);
          if (!concept) return { error: 'No such article' };
          read.set(concept.id, concept);
          return {
            id: concept.id,
            title: concept.title,
            body: escapeArticleBody(concept.body.slice(0, MAX_BODY)),
          };
        },
      },
    },
  };
}
