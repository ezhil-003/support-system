import { cosineDistance, kbChunks, sql, type SQL } from '@support-system/db';
import { ok, type AppError, type Result } from '@support-system/result';
import config from '@/config/environment.js';
import database from '@/utils/db.js';
import { defaultEmbedder, type Embedder } from './embedder.js';
import { fuse, type FusedHit, type LexicalHit } from './fusion.js';

const CANDIDATES = 20;

export interface SearchOptions {
  source: 'article' | 'ticket';
  limit: number;
  /** An extra SQL condition on `kb_chunks`: the caller's visibility rule. */
  where: SQL;
  embedder?: Embedder | null;
}

export interface SearchResult {
  hits: FusedHit[];
  /** 'lexical' when the question couldn't be embedded. */
  mode: 'hybrid' | 'lexical';
}

// `plainto_tsquery` requires every word; a customer's sentence never matches
// that, so any word may match and the ranking and cut-off do the rest.
function anyWordQuery(question: string): SQL {
  return sql`to_tsquery('english', replace(plainto_tsquery('english', ${question})::text, '&', '|'))`;
}

/** Hybrid search over the derived index. */
export async function searchChunks(
  question: string,
  options: SearchOptions,
): Promise<Result<SearchResult, AppError>> {
  const embedder =
    options.embedder === undefined ? defaultEmbedder : options.embedder;
  const text = question.slice(0, 2000);
  const scope = sql`${kbChunks.source} = ${options.source} and (${options.where})`;

  const lexical = await database.query(async (client) => {
    const rows = await client.execute<{
      source_id: string;
      coverage: number;
    }>(sql`
      with question as (
        select ${anyWordQuery(text)} as query,
               tsvector_to_array(to_tsvector('english', ${text})) as words
      )
      select ${kbChunks.sourceId} as source_id,
             cardinality(array(
               select unnest(question.words)
               intersect
               select unnest(tsvector_to_array(${kbChunks.searchText}))
             ))::float / greatest(cardinality(question.words), 1) as coverage
      from ${kbChunks}, question
      where ${scope} and ${kbChunks.searchText} @@ question.query
      order by ts_rank(${kbChunks.searchText}, question.query) desc,
               ${kbChunks.sourceId}
      limit ${CANDIDATES}
    `);
    return rows.rows.map<LexicalHit>((row) => ({
      sourceId: row.source_id,
      coverage: Number(row.coverage),
    }));
  }, 'retrieval.lexical');
  if (lexical.isErr()) return lexical;

  const embedded = embedder ? await embedder.embed([text], 'query') : undefined;
  const vector = embedded?.isOk() ? embedded.value[0] : undefined;

  let similar: { sourceId: string; similarity: number }[] = [];
  if (embedder && vector) {
    const distance = cosineDistance(kbChunks.embedding, vector);
    const nearest = await database.query(
      (client) =>
        client
          .select({
            sourceId: kbChunks.sourceId,
            similarity: sql<number>`1 - (${distance})`,
          })
          .from(kbChunks)
          .where(
            sql`${scope} and ${kbChunks.embedding} is not null and ${kbChunks.embeddingModel} = ${embedder.model}`,
          )
          .orderBy(distance)
          .limit(CANDIDATES),
      'retrieval.vector',
    );
    if (nearest.isErr()) return nearest;
    similar = nearest.value.map((row) => ({
      sourceId: row.sourceId,
      similarity: Number(row.similarity),
    }));
  }

  return ok({
    hits: fuse(lexical.value, similar, config.kb, options.limit),
    mode: similar.length > 0 ? 'hybrid' : 'lexical',
  });
}
