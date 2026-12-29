import {
  answerCache,
  and,
  cosineDistance,
  eq,
  isNotNull,
  ne,
  sql,
} from '@support-system/db';
import {
  chatResponseDataSchema,
  type ChatResponseData,
} from '@support-system/contracts';
import { defaultEmbedder, type Embedder } from '@/retrieval/embedder.js';
import { hashText } from '@/retrieval/chunker.js';
import database from '@/utils/db.js';

/** High on purpose: a near miss serves the answer to a different question. */
const MIN_SIMILARITY = 0.95;

export interface CacheKey {
  bundleHash: string;
  question: string;
}

export interface AnswerCache {
  find(key: CacheKey): Promise<ChatResponseData | undefined>;
  save(key: CacheKey, response: ChatResponseData): Promise<void>;
}

const normalize = (question: string) =>
  question
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[?!. ]+$/, '');

/**
 * Stores answers that passed every check and depend only on the help articles.
 * Best effort: a cache that fails is a cache that misses.
 */
export function createAnswerCache(
  embedder: Embedder | undefined = defaultEmbedder,
): AnswerCache {
  const vectorOf = async (question: string) => {
    const result = await embedder?.embed([normalize(question)], 'query');
    return result?.isOk() ? result.value[0] : undefined;
  };

  return {
    async find({ bundleHash, question }) {
      if (!database.isConnected()) return undefined;
      const questionHash = hashText(normalize(question));
      const sameBundle = eq(answerCache.bundleHash, bundleHash);

      const exact = await database.query(
        (client) =>
          client
            .update(answerCache)
            .set({ hits: sql`${answerCache.hits} + 1` })
            .where(and(sameBundle, eq(answerCache.questionHash, questionHash)))
            .returning({ response: answerCache.response }),
        'ai.cache.find_exact',
      );
      let stored = exact.isOk() ? exact.value[0]?.response : undefined;

      const vector = stored ? undefined : await vectorOf(question);
      if (vector) {
        const distance = cosineDistance(answerCache.embedding, vector);
        const near = await database.query(
          (client) =>
            client
              .select({ response: answerCache.response })
              .from(answerCache)
              .where(
                and(
                  sameBundle,
                  isNotNull(answerCache.embedding),
                  sql`${distance} <= ${1 - MIN_SIMILARITY}`,
                ),
              )
              .orderBy(distance)
              .limit(1),
          'ai.cache.find_similar',
        );
        stored = near.isOk() ? near.value[0]?.response : undefined;
      }

      const parsed = chatResponseDataSchema.safeParse(stored);
      return parsed.success ? parsed.data : undefined;
    },

    async save({ bundleHash, question }, response) {
      if (!database.isConnected()) return;
      const questionHash = hashText(normalize(question));
      const embedding = await vectorOf(question);
      await database.tx(async (tx) => {
        // Answers from an older version of the articles are never served again.
        await tx
          .delete(answerCache)
          .where(ne(answerCache.bundleHash, bundleHash));
        await tx
          .insert(answerCache)
          .values({ bundleHash, questionHash, embedding, response })
          .onConflictDoNothing();
      }, 'ai.cache.save');
    },
  };
}
