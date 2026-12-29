import { ok } from '@support-system/result';
import { describe, expect, it } from 'vitest';
import {
  KnowledgeService,
  resolveKnowledgeDir,
} from '@/knowledge/knowledge.service.js';
import { splitBody } from './chunker.js';
import { HttpEmbedder } from './embedder.js';
import { fuse } from './fusion.js';

const thresholds = { minSimilarity: 0.35, minCoverage: 0.3 };

describe('rank fusion', () => {
  it('puts what both searches found above what one found', () => {
    const hits = fuse(
      [
        { sourceId: 'a', coverage: 0.5 },
        { sourceId: 'b', coverage: 0.5 },
      ],
      [
        { sourceId: 'b', similarity: 0.8 },
        { sourceId: 'c', similarity: 0.7 },
      ],
      thresholds,
      3,
    );
    expect(hits.map((h) => h.sourceId)).toEqual(['b', 'a', 'c']);
  });

  it('drops a match that is weak on both signals', () => {
    const hits = fuse(
      [{ sourceId: 'weak', coverage: 0.1 }],
      [{ sourceId: 'weak', similarity: 0.2 }],
      thresholds,
      3,
    );
    expect(hits).toEqual([]);
  });

  it('counts several chunks of one article once', () => {
    const hits = fuse(
      [
        { sourceId: 'a', coverage: 0.9 },
        { sourceId: 'a', coverage: 0.4 },
      ],
      [],
      thresholds,
      3,
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]?.coverage).toBe(0.9);
  });
});

describe('chunking', () => {
  it('leaves a short article whole and splits a long one at headings', () => {
    expect(splitBody('# One\nshort', 400)).toEqual(['# One\nshort']);
    const section = (name: string) => `# ${name}\n${'word '.repeat(60)}`;
    const parts = splitBody(
      [section('A'), section('B'), section('C')].join('\n'),
      100,
    );
    expect(parts).toHaveLength(3);
    expect(parts[1]?.startsWith('# B')).toBe(true);
  });
});

describe('embedder', () => {
  const vector = (value: number) => Array<number>(1024).fill(value);

  it('says whether it embeds a question or a passage, and keeps order', async () => {
    const bodies: Record<string, unknown>[] = [];
    const embedder = new HttpEmbedder({
      baseUrl: 'https://host.test/v1/',
      apiKey: 'key',
      model: 'embed-model',
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(
          JSON.stringify({
            data: [
              { index: 1, embedding: vector(2) },
              { index: 0, embedding: vector(1) },
            ],
          }),
        );
      },
    });

    const result = await embedder.embed(['one', 'two'], 'passage');

    expect(result.isOk() && result.value.map((v) => v[0])).toEqual([1, 2]);
    expect(bodies[0]).toMatchObject({
      input_type: 'passage',
      dimensions: 1024,
    });
  });

  it('stops calling a host that just failed, then tries again', async () => {
    let calls = 0;
    let time = 1000;
    const embedder = new HttpEmbedder({
      baseUrl: 'https://host.test/v1',
      apiKey: 'key',
      model: 'embed-model',
      now: () => time,
      fetch: async () => {
        calls += 1;
        return new Response('DEGRADED', { status: 400 });
      },
    });

    expect((await embedder.embed(['a'], 'query')).isErr()).toBe(true);
    expect((await embedder.embed(['b'], 'query')).isErr()).toBe(true);
    expect(calls).toBe(1);

    time += 61_000;
    await embedder.embed(['c'], 'query');
    expect(calls).toBe(2);
  });
});

describe('the rag strategy', () => {
  const load = (retrieved: string[]) => {
    const asked: { allowed: readonly string[] }[] = [];
    const service = new KnowledgeService({
      retriever: async (_question, allowed) => {
        asked.push({ allowed });
        return ok({ ids: retrieved, mode: 'hybrid' });
      },
    });
    service.load({ dir: resolveKnowledgeDir('./knowledge'), strategy: 'rag' });
    return { service, asked };
  };

  it('puts only the retrieved articles in the prompt', async () => {
    const { service } = load(['billing/request-refund']);
    const context = await service.contextFor('money back');
    expect(context.isOk() && context.value.concepts.map((c) => c.id)).toEqual([
      'billing/request-refund',
    ]);
  });

  it('never offers agent guidance to search, nor returns it', async () => {
    const { service, asked } = load(['billing/refund-policy']);
    const context = await service.contextFor('refund rules');

    expect(service.getAgentConcepts().length).toBeGreaterThan(0);
    for (const guide of service.getAgentConcepts()) {
      expect(asked[0]?.allowed).not.toContain(guide.id);
    }
    expect(context.isOk() && context.value.concepts).toEqual([]);
  });
});
