import { EMBEDDING_DIMENSIONS } from '@support-system/db';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import { z } from 'zod';
import config from '@/config/environment.js';
import appLogger from '@/utils/logger.js';

/** Retrieval models embed a question and the text that answers it differently. */
export type EmbeddingKind = 'query' | 'passage';

export interface Embedder {
  readonly model: string;
  embed(
    texts: readonly string[],
    kind: EmbeddingKind,
  ): Promise<Result<number[][], AppError>>;
}

const TIMEOUT_MS = 8_000;
/** After a failure, don't make every request wait for a host that is down. */
const COOL_DOWN_MS = 60_000;
const BATCH_SIZE = 32;
const QUERY_CACHE_SIZE = 200;

const responseSchema = z.object({
  data: z.array(
    z.object({
      index: z.number().int().nonnegative(),
      embedding: z.array(z.number()).length(EMBEDDING_DIMENSIONS),
    }),
  ),
});

export interface HttpEmbedderOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  fetch?: typeof fetch;
  now?: () => number;
}

/**
 * Calls an OpenAI-style `/embeddings` endpoint. Written by hand because NVIDIA's
 * retrieval models need `input_type`, which the AI SDK embedder doesn't send.
 */
export class HttpEmbedder implements Embedder {
  readonly model: string;
  private readonly options: HttpEmbedderOptions;
  private unavailableUntil = 0;
  private readonly queries = new Map<string, number[]>();

  constructor(options: HttpEmbedderOptions) {
    this.options = options;
    this.model = options.model;
  }

  async embed(
    texts: readonly string[],
    kind: EmbeddingKind,
  ): Promise<Result<number[][], AppError>> {
    if (texts.length === 0) return ok([]);
    // One question is looked up in the answer cache and then searched for.
    const cacheKey =
      kind === 'query' && texts.length === 1 ? texts[0] : undefined;
    const cached = cacheKey ? this.queries.get(cacheKey) : undefined;
    if (cached) return ok([cached]);

    const now = this.options.now?.() ?? Date.now();
    if (now < this.unavailableUntil) {
      return err(
        AppErrors.externalService('embeddings', 'Embeddings are unavailable'),
      );
    }

    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      const batch = await this.request(
        texts.slice(start, start + BATCH_SIZE),
        kind,
      );
      if (batch.isErr()) {
        this.unavailableUntil = now + COOL_DOWN_MS;
        appLogger
          .wide('embeddings.failed')
          .business('embeddings', { model: this.model, kind })
          .error(batch.error)
          .emit('warn');
        return batch;
      }
      vectors.push(...batch.value);
    }

    if (cacheKey && vectors[0]) {
      this.queries.set(cacheKey, vectors[0]);
      if (this.queries.size > QUERY_CACHE_SIZE) {
        this.queries.delete(this.queries.keys().next().value as string);
      }
    }
    return ok(vectors);
  }

  private async request(
    input: readonly string[],
    kind: EmbeddingKind,
  ): Promise<Result<number[][], AppError>> {
    // The text being embedded is customer data: errors carry a status only.
    const failed = (reason: string) =>
      err(
        AppErrors.externalService('embeddings', 'Embeddings are unavailable', {
          cause: new Error(reason),
        }),
      );

    try {
      const send = this.options.fetch ?? fetch;
      const response = await send(
        `${this.options.baseUrl.replace(/\/$/, '')}/embeddings`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.options.apiKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            model: this.model,
            input,
            input_type: kind,
            dimensions: EMBEDDING_DIMENSIONS,
            encoding_format: 'float',
            truncate: 'END',
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (!response.ok) return failed(`HTTP ${response.status}`);

      const parsed = responseSchema.safeParse(await response.json());
      if (!parsed.success || parsed.data.data.length !== input.length) {
        return failed('Unexpected response shape');
      }
      return ok(
        parsed.data.data
          .toSorted((a, b) => a.index - b.index)
          .map((item) => item.embedding),
      );
    } catch {
      return failed('Request failed or timed out');
    }
  }
}

function createDefaultEmbedder(): Embedder | undefined {
  const { enabled, baseUrl, apiKey, model } = config.embedding;
  if (!enabled || !baseUrl || !apiKey) return undefined;
  return new HttpEmbedder({ baseUrl, apiKey, model });
}

/** Undefined when embeddings are off: search then uses keywords only. */
export const defaultEmbedder: Embedder | undefined = createDefaultEmbedder();
