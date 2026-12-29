/** Standard constant: keeps first place from drowning out everything else. */
const RRF_K = 60;

export interface LexicalHit {
  sourceId: string;
  /** Share of the question's meaningful words found in the passage. */
  coverage: number;
}

export interface VectorHit {
  sourceId: string;
  /** Cosine similarity. */
  similarity: number;
}

export interface FusedHit {
  sourceId: string;
  score: number;
  coverage: number;
  similarity: number;
}

export interface Thresholds {
  minSimilarity: number;
  minCoverage: number;
}

/**
 * Reciprocal rank fusion of both searches. Ranks are fused because keyword and
 * vector scores are on different scales; the cut-off uses the raw signals,
 * because a rank says nothing about whether the best match is any good.
 * Each list must be in rank order.
 */
export function fuse(
  lexical: readonly LexicalHit[],
  vectors: readonly VectorHit[],
  thresholds: Thresholds,
  limit: number,
): FusedHit[] {
  const hits = new Map<string, FusedHit>();
  const hitFor = (sourceId: string) => {
    const existing = hits.get(sourceId);
    if (existing) return existing;
    const created = { sourceId, score: 0, coverage: 0, similarity: 0 };
    hits.set(sourceId, created);
    return created;
  };
  // Several chunks of one source count once, at their best rank.
  const best = <T extends { sourceId: string }>(list: readonly T[]) =>
    list.filter(
      (item, index) =>
        list.findIndex((other) => other.sourceId === item.sourceId) === index,
    );

  for (const [rank, hit] of best(lexical).entries()) {
    const target = hitFor(hit.sourceId);
    target.score += 1 / (RRF_K + rank + 1);
    target.coverage = hit.coverage;
  }
  for (const [rank, hit] of best(vectors).entries()) {
    const target = hitFor(hit.sourceId);
    target.score += 1 / (RRF_K + rank + 1);
    target.similarity = hit.similarity;
  }

  return [...hits.values()]
    .filter(
      (hit) =>
        hit.similarity >= thresholds.minSimilarity ||
        (hit.coverage > 0 && hit.coverage >= thresholds.minCoverage),
    )
    .toSorted(
      (a, b) => b.score - a.score || a.sourceId.localeCompare(b.sourceId),
    )
    .slice(0, limit);
}
