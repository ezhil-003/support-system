import { quoteAppearsInBody } from '@/knowledge/context.js';
import type { KnowledgeConcept } from '@/knowledge/types.js';

/** Cited articles that really exist and that at least one quote comes from. */
export function verifiedSources(
  sourceIds: readonly string[],
  evidence: readonly string[],
  concepts: readonly KnowledgeConcept[],
): KnowledgeConcept[] {
  const cited = new Set(sourceIds);
  return concepts.filter(
    (concept) =>
      cited.has(concept.id) &&
      evidence.some((quote) => quoteAppearsInBody(quote, concept.body)),
  );
}

// "1. " at the start of a line, or after a sentence in a one-line list.
const LIST_MARKER = /(^\s*|[.!?:]\s+)\d{1,2}[.)](?=\s)/gm;

function numbersIn(text: string): Set<number> {
  return new Set((text.match(/\d+/g) ?? []).map(Number));
}

/**
 * Numbers are where a wrong answer does harm (prices, deadlines, limits), and
 * they can be checked exactly: each one must occur in what the model was given.
 */
export function inventedNumbers(
  answer: string,
  given: readonly string[],
  maxCount = 0,
): number[] {
  const known = numbersIn(given.join('\n'));
  return [...numbersIn(answer.replace(LIST_MARKER, '$1'))].filter(
    // Counting the tickets it was shown is not inventing.
    (n) => !known.has(n) && !(n > 0 && n <= maxCount),
  );
}

/** Words that state something was done, or that the customer qualifies. */
const CLAIMS = [
  /\b(?:i|we)(?:['’]ve| have)?(?: now| already| also| just)? (checked|reviewed|verified|confirmed|processed|issued|refunded|approved|escalated|fixed|credited)\b/gi,
  /\b(?:has|have) (?:now |already )?been (checked|reviewed|verified|confirmed|processed|issued|refunded|approved|escalated|fixed|credited)\b/gi,
  /\b(?:you(?:['’]re| are)|is|are) (eligible)\b/gi,
  /\b(?:you|it|this|that|charge) (qualif)(?:y|ies)\b/gi,
  /\bcan (confirm)\b/gi,
];
/**
 * "We will check whether it is eligible" claims nothing. Only the same clause
 * counts: "Since you paid after cancelling, it qualifies" is still a claim.
 */
const CONDITIONAL =
  /\b(?:if|whether|once|after|until|when|unless)\b[^.!?,;:\n]*$/i;

/**
 * Statements in a draft that only an agent can make, and that none of the
 * agent's own words (messages or instructions) support.
 */
export function unbackedClaims(
  draft: string,
  agentWords: readonly string[],
): string[] {
  const said = agentWords.join('\n').toLowerCase();
  const found = new Set<string>();
  for (const pattern of CLAIMS) {
    for (const match of draft.matchAll(pattern)) {
      if (CONDITIONAL.test(draft.slice(0, match.index))) continue;
      if (!said.includes((match[1] ?? '').toLowerCase())) found.add(match[0]);
    }
  }
  return [...found];
}
