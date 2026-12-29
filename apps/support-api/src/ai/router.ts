/**
 * Decides in code what a chat message needs, before any tokens are spent. A
 * wrong guess is safe: the model can still search the articles with a tool.
 */
export type QuestionRoute = 'small_talk' | 'own_tickets' | 'knowledge';

const SMALL_TALK =
  /^(?:(?:hi|hello|hey|hiya|good (?:morning|afternoon|evening)|thanks|thank you|thx|ok|okay|cheers|bye)(?: there)?[\s!.,]*)+$/i;

const OWN_TICKETS = [
  /\b(?:my|our)\b(?: \w+){0,3} tickets?\b/i,
  /\bany (?:news|updates?)\b/i,
  /\bstatus of (?:my|our)\b/i,
];

/** "How do I close my ticket?" is a question about the product. */
const HOW_TO = /\b(?:how|can i|where do|what happens)\b/i;

export function routeQuestion(message: string): QuestionRoute {
  const text = message.trim();
  if (SMALL_TALK.test(text)) return 'small_talk';
  if (!HOW_TO.test(text) && OWN_TICKETS.some((p) => p.test(text))) {
    return 'own_tickets';
  }
  return 'knowledge';
}
