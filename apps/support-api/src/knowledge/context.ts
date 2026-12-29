import type { KnowledgeConcept } from './types.js';

function escapeXmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function escapeArticleBody(body: string): string {
  return body.replaceAll('</', '<\\/');
}

export function renderKnowledge(concepts: readonly KnowledgeConcept[]): string {
  if (concepts.length === 0) {
    return '<knowledge>\n</knowledge>';
  }

  const blocks = concepts.map((concept) => {
    const attrs = [
      `id="${escapeXmlAttribute(concept.id)}"`,
      `title="${escapeXmlAttribute(concept.title)}"`,
      `type="${escapeXmlAttribute(concept.type)}"`,
      `trust="${escapeXmlAttribute(concept.trust)}"`,
      ...(concept.isStale ? ['stale="true"'] : []),
    ].join(' ');

    return `<article ${attrs}>\n${escapeArticleBody(concept.body)}\n</article>`;
  });

  return `<knowledge>\n${blocks.join('\n')}\n</knowledge>`;
}

export function normalizeForQuote(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('\u2018', "'")
    .replaceAll('\u2019', "'")
    .replaceAll('\u201C', '"')
    .replaceAll('\u201D', '"')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function quoteAppearsInBody(quote: string, body: string): boolean {
  const normalizedQuote = normalizeForQuote(quote);
  if (normalizedQuote.length < 8) {
    return false;
  }
  const normalizedBody = normalizeForQuote(body);
  return normalizedBody.includes(normalizedQuote);
}
