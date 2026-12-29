import { inArray, kbChunks } from '@support-system/db';
import { ok, type AppError, type Result } from '@support-system/result';
import database from '@/utils/db.js';
import type { Embedder } from './embedder.js';
import { searchChunks } from './search.js';

export interface ArticleMatch {
  ids: string[];
  mode: 'hybrid' | 'lexical';
}

/**
 * Finds the articles closest to a question. Null means search isn't available
 * at all, so the caller must use another strategy.
 */
export type ArticleRetriever = (
  question: string,
  /** The articles this caller may see. Nothing else can be returned. */
  allowedIds: readonly string[],
  limit: number,
) => Promise<Result<ArticleMatch | null, AppError>>;

export function createArticleRetriever(
  embedder?: Embedder | null,
): ArticleRetriever {
  return async (question, allowedIds, limit) => {
    if (!database.isConnected()) return ok(null);
    if (allowedIds.length === 0) return ok({ ids: [], mode: 'lexical' });
    const found = await searchChunks(question, {
      source: 'article',
      limit,
      where: inArray(kbChunks.sourceId, [...allowedIds]),
      embedder,
    });
    if (found.isErr()) return found;
    return ok({
      ids: found.value.hits.map((hit) => hit.sourceId),
      mode: found.value.mode,
    });
  };
}
