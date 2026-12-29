import { describe, expect, it } from 'vitest';
import {
  inventedNumbers,
  unbackedClaims,
  verifiedSources,
} from './grounding.js';
import { toPlainText } from './schemas.js';
import type { KnowledgeConcept } from '@/knowledge/types.js';

const article = (id: string, body: string) =>
  ({ id, title: id, body }) as KnowledgeConcept;

describe('answer grounding', () => {
  it('drops a cited article that no quote comes from', () => {
    const concepts = [
      article('refunds', 'Refunds are decided by a person on our team.'),
      article('password', 'Follow the link within 1 hour.'),
    ];
    expect(
      verifiedSources(
        ['refunds', 'password', 'made/up'],
        ['follow the link within 1 hour'],
        concepts,
      ).map((c) => c.id),
    ).toEqual(['password']);
  });

  it('removes Markdown markers but keeps line breaks and ordinary symbols', () => {
    expect(
      toPlainText('## Steps\n**Open** `Settings`\n\n2 * 3 <b>ok</b>'),
    ).toBe('Steps\nOpen Settings\n\n2 * 3 ok');
  });

  it('flags numbers that were not in the material, but not list markers', () => {
    const given = ['The link works for 1 hour.', '{"opened":"2026-12-05"}'];
    expect(inventedNumbers('1. Open it.\n2. Wait 1 hour.', given)).toEqual([]);
    expect(inventedNumbers('Opened on 5 December 2026.', given)).toEqual([]);
    expect(inventedNumbers('Refunds take 14 days.', given)).toEqual([14]);
    expect(inventedNumbers('You have 3 tickets.', given, 3)).toEqual([]);
  });
});

describe('numbered steps on one line', () => {
  it('are list markers, but a number ending a sentence is not', () => {
    expect(
      inventedNumbers('1. Check the charge. 2. Refund it. 3. Reply.', []),
    ).toEqual([]);
    expect(inventedNumbers('Charged on March 12. Please check.', [])).toEqual([
      12,
    ]);
  });
});

describe('claims a draft may not make', () => {
  it('flags work and eligibility that no agent message states', () => {
    expect(
      unbackedClaims(
        "I've reviewed your ledger and can confirm the charge is eligible.",
        ['I am checking your billing ledger now.'],
      ),
    ).toEqual(["I've reviewed", 'is eligible', 'can confirm']);
    expect(unbackedClaims('It qualifies for a refund.', [])).toEqual([
      'It qualifies',
    ]);
    expect(
      unbackedClaims(
        'Since the charge was made after your cancellation, it qualifies.',
        [],
      ),
    ).toEqual(['it qualifies']);
  });

  it('allows what the agent said, and conditions', () => {
    expect(
      unbackedClaims('We have refunded the second charge.', [
        'I refunded the second charge this morning.',
      ]),
    ).toEqual([]);
    expect(
      unbackedClaims(
        'We will check whether the charge is eligible. Once we have reviewed it, we will reply.',
        [],
      ),
    ).toEqual([]);
  });
});
