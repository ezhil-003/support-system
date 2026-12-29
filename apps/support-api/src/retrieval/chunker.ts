import { createHash } from 'node:crypto';
import { estimateTokens } from '@/knowledge/tokens.js';
import type { KnowledgeConcept } from '@/knowledge/types.js';

/** Articles are written to be read whole; only longer ones are split. */
const MAX_CHUNK_TOKENS = 400;

export interface Chunk {
  chunkIndex: number;
  title: string;
  keywords: string;
  content: string;
  contentHash: string;
}

export function hashText(...parts: string[]): string {
  return createHash('sha256').update(parts.join('\u0000')).digest('hex');
}

/** Splits at headings, packing neighbouring sections up to the limit. */
export function splitBody(body: string, maxTokens = MAX_CHUNK_TOKENS) {
  if (estimateTokens(body) <= maxTokens) return [body];
  const sections = body.split(/\n(?=#{1,6} )/);
  const parts: string[] = [];
  for (const section of sections) {
    const last = parts.at(-1);
    if (last && estimateTokens(`${last}\n${section}`) <= maxTokens) {
      parts[parts.length - 1] = `${last}\n${section}`;
    } else {
      parts.push(section);
    }
  }
  return parts;
}

export function chunkConcept(concept: KnowledgeConcept): Chunk[] {
  const keywords = `${concept.description} ${concept.tags.join(' ')}`;
  return splitBody(concept.body).map((content, chunkIndex) => ({
    chunkIndex,
    title: concept.title.slice(0, 200),
    keywords,
    content,
    contentHash: hashText(concept.title, keywords, content),
  }));
}

/** What gets embedded: a chunk on its own often doesn't say what it is about. */
export function embeddingText(chunk: {
  title: string;
  keywords: string;
  content: string;
}): string {
  return `${chunk.title}\n${chunk.keywords}\n${chunk.content}`;
}
