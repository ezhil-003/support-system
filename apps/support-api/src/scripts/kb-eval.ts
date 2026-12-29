import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { AiService } from '@/ai/ai.service.js';
import { OpenAiCompatibleProvider } from '@/ai/openai-compatible.provider.js';
import type { AiProvider } from '@/ai/provider.js';
import config from '@/config/environment.js';
import {
  KnowledgeService,
  resolveKnowledgeDir,
} from '@/knowledge/knowledge.service.js';
import type { KnowledgeStrategy } from '@/knowledge/types.js';
import { embedPending, syncArticleIndex } from '@/retrieval/indexer.js';
import database, { initDatabase } from '@/utils/db.js';

/**
 * Runs the golden questions through each knowledge strategy and compares them.
 *
 *   pnpm kb:eval                  full and rag, with the real model
 *   pnpm kb:eval retrieval        search only: free, no model calls
 *   pnpm kb:eval rag              one strategy
 */
const STRATEGIES = ['full', 'index', 'rag'] as const;
/** Free hosts allow about 40 requests a minute. */
const PAUSE_MS = 1600;

const questions = z
  .array(
    z.strictObject({ question: z.string(), expect: z.string().nullable() }),
  )
  .parse(
    JSON.parse(
      readFileSync(
        new URL('../../eval/kb-questions.json', import.meta.url),
        'utf8',
      ),
    ),
  );
const answerable = questions.filter((q) => q.expect !== null);
const unanswerable = questions.length - answerable.length;

const percent = (part: number, whole: number) =>
  whole === 0 ? 'n/a' : `${Math.round((part / whole) * 100)}%`;
const print = (line: string) => process.stdout.write(`${line}\n`);

function load(strategy: KnowledgeStrategy) {
  const knowledge = new KnowledgeService();
  if (!knowledge.load({ dir: resolveKnowledgeDir(), strategy })) {
    throw new Error('Knowledge bundle not loaded');
  }
  return knowledge;
}

async function evaluateRetrieval() {
  const knowledge = load('rag');
  let found = 0;
  let rejected = 0;
  const misses: string[] = [];
  for (const { question, expect } of questions) {
    const result = await knowledge.search(question);
    if (result.isErr()) throw result.error;
    const ids = (result.value ?? []).map((c) => c.id);
    if (expect === null) rejected += ids.length === 0 ? 1 : 0;
    else if (ids.includes(expect)) found += 1;
    else misses.push(`${question} -> ${ids.join(', ') || '(nothing)'}`);
  }
  print(
    `retrieval: expected article in top 3 for ${percent(found, answerable.length)}; nothing returned for ${percent(rejected, unanswerable)} of unanswerable`,
  );
  for (const miss of misses) print(`  miss: ${miss}`);
}

/** The real model, with the tokens of every call added up. */
function countingProvider() {
  const { apiKey, baseUrl, model, extraBody } = config.ai;
  if (!apiKey || !baseUrl || !model) throw new Error('AI is not configured');
  const inner = new OpenAiCompatibleProvider({
    apiKey,
    baseUrl,
    model,
    extraBody,
  });
  const total = { input: 0, output: 0 };
  const provider: AiProvider = {
    name: inner.name,
    model: inner.model,
    completeText: (request) => inner.completeText(request),
    async completeJson(request) {
      const result = await inner.completeJson(request);
      if (result.isOk()) {
        const { inputTokens, outputTokens } = result.value.usage;
        total.input += inputTokens;
        total.output += outputTokens;
      }
      return result;
    },
  };
  return { provider, total };
}

async function evaluate(strategy: (typeof STRATEGIES)[number]) {
  const knowledge = load(strategy);
  const { provider, total } = countingProvider();
  const service = new AiService({
    provider,
    knowledge,
    cache: null,
    telemetry: false,
  });
  let answered = 0;
  let cited = 0;
  let fellBack = 0;
  let errors = 0;
  const latencies: number[] = [];
  const failures: string[] = [];

  for (const { question, expect } of questions) {
    const start = Date.now();
    const result = await service.answerQuestion({
      message: question,
      history: [],
    });
    latencies.push(Date.now() - start);
    await sleep(PAUSE_MS);

    if (result.isErr()) {
      errors += 1;
      failures.push(`${question} -> error ${result.error._tag}`);
      continue;
    }
    const { answered: ok, sources } = result.value;
    const ids = sources.map((s) => s.id);
    if (expect === null) {
      if (!ok) fellBack += 1;
      else failures.push(`${question} -> answered, should not have`);
    } else {
      if (ok) answered += 1;
      if (ids.includes(expect)) cited += 1;
      else failures.push(`${question} -> ${ids.join(', ') || 'no answer'}`);
    }
  }

  latencies.sort((a, b) => a - b);
  print(
    `${strategy}: answered ${percent(answered, answerable.length)}, cited the right article ${percent(cited, answerable.length)}, fallback ${percent(fellBack, unanswerable)}, ` +
      `${Math.round(total.input / questions.length)} input + ${Math.round(total.output / questions.length)} output tokens/question, ` +
      `median ${latencies[Math.floor(latencies.length / 2)]} ms, p95 ${latencies[Math.floor(latencies.length * 0.95)]} ms, ${errors} error(s)`,
  );
  for (const failure of failures) print(`  ${failure}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const connected = await initDatabase(config.databaseUrl);
  if (connected.isErr()) throw connected.error;

  try {
    const indexed = await syncArticleIndex([
      ...load('rag').getActiveConcepts(),
    ]);
    if (indexed.isErr()) throw indexed.error;
    const embedded = await embedPending();
    print(
      `${questions.length} questions (${unanswerable} unanswerable). Embeddings: ${embedded.isOk() ? config.embedding.model : 'unavailable, keyword search only'}.`,
    );

    await evaluateRetrieval();
    if (args.includes('retrieval')) return;
    const chosen = STRATEGIES.filter((s) => args.includes(s));
    for (const strategy of chosen.length
      ? chosen
      : (['full', 'rag'] as const)) {
      await evaluate(strategy);
    }
  } finally {
    await database.close();
  }
}

main().catch((cause: unknown) => {
  process.stderr.write(
    `kb:eval failed: ${cause instanceof Error ? cause.message : String(cause)}\n`,
  );
  process.exit(1);
});
