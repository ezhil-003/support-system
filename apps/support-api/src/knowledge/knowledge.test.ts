import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ok } from '@support-system/result';
import type { AiProvider } from '@/ai/provider.js';
import { loadBundle } from './bundle.js';
import {
  normalizeForQuote,
  quoteAppearsInBody,
  renderKnowledge,
} from './context.js';
import { KnowledgeService, resolveKnowledgeDir } from './knowledge.service.js';

describe('OKF knowledge bundle loader, renderer & strategies', () => {
  it('loads and lints the shipped starter OKF bundle with zero errors', () => {
    const dir = resolveKnowledgeDir('./knowledge');
    const result = loadBundle(dir, { budgetTokens: 16_000 });
    expect(result.isOk()).toBe(true);
    if (result.isErr()) return;

    const bundle = result.value;
    const errors = bundle.issues.filter((i) => i.level === 'error');
    expect(errors).toEqual([]);
    expect(bundle.okfVersion).toBe('0.2');
    expect(bundle.activeConcepts.length).toBe(11);

    // Deterministic sorted concept IDs
    const ids = bundle.activeConcepts.map((c) => c.id);
    expect(ids).toEqual([...ids].sort((a, b) => a.localeCompare(b)));
    expect(ids).toContain('account/reset-password');
    expect(ids).toContain('billing/request-refund');
    expect(ids).toContain('account/update-account-details');
    expect(ids).toContain('general/contact-support');
  });

  it('handles frontmatter rules, trust tiers, stale flags, drafts, unknown keys, and broken links', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'okf-test-'));
    try {
      mkdirSync(join(tempDir, 'account'), { recursive: true });
      mkdirSync(join(tempDir, 'billing'), { recursive: true });
      mkdirSync(join(tempDir, 'invalid_dir'), { recursive: true });

      // Valid human-reviewed stale concept with extra unknown key + broken link + closing tag in body
      writeFileSync(
        join(tempDir, 'account', 'reset.md'),
        `---
type: Help Article
title: Reset password
description: How to reset password.
tags: [password]
status: stable
stale_after: 2025-01-01T00:00:00Z
verified: { by: "human:alex", at: "2025-01-01T00:00:00Z" }
custom_extension_key: preserved-value
---
Click **Forgot password** and check </article> safely. See [missing](/billing/nope.md).`,
      );

      // Draft concept (excluded from activeConcepts)
      writeFileSync(
        join(tempDir, 'billing', 'draft-policy.md'),
        `---
type: Help Article
title: Draft policy
description: Work in progress.
tags: [billing]
status: draft
---
Draft content.`,
      );

      // Missing type (skipped with error)
      writeFileSync(
        join(tempDir, 'billing', 'no-type.md'),
        `---
title: Missing type
description: Invalid.
tags: [billing]
---
Body.`,
      );

      // Invalid directory (skipped with error)
      writeFileSync(
        join(tempDir, 'invalid_dir', 'foo.md'),
        `---
type: Help Article
title: Bad dir
description: Invalid category directory.
tags: [other]
---
Body.`,
      );

      const loaded = loadBundle(tempDir, {
        now: new Date('2026-12-28T00:00:00Z'),
      });
      expect(loaded.isOk()).toBe(true);
      if (loaded.isErr()) return;

      const bundle = loaded.value;
      expect(bundle.concepts).toHaveLength(2);
      expect(bundle.activeConcepts).toHaveLength(1);

      const reset = bundle.activeConcepts[0]!;
      expect(reset.id).toBe('account/reset');
      expect(reset.trust).toBe('human-reviewed');
      expect(reset.isStale).toBe(true);
      expect(reset.extraFrontmatter.custom_extension_key).toBe(
        'preserved-value',
      );

      const rendered = renderKnowledge(bundle.activeConcepts);
      expect(rendered).toContain('stale="true"');
      expect(rendered).toContain('trust="human-reviewed"');
      expect(rendered).toContain('<\\/article>');

      // Errors recorded for missing type + invalid directory; warning for broken link
      expect(
        bundle.issues.some(
          (i) => i.level === 'error' && i.file === 'billing/no-type.md',
        ),
      ).toBe(true);
      expect(
        bundle.issues.some(
          (i) => i.level === 'error' && i.file === 'invalid_dir/foo.md',
        ),
      ).toBe(true);
      expect(
        bundle.issues.some(
          (i) => i.level === 'warn' && i.message.includes('Broken'),
        ),
      ).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('normalizes markdown, curly quotes, and whitespace for verbatim evidence checks', () => {
    const body =
      'Open the sign-in page and choose **Forgot password**. “Links expire” after\n1 hour.';
    expect(
      quoteAppearsInBody(
        'choose Forgot password. "Links expire" after 1 hour.',
        body,
      ),
    ).toBe(true);
    expect(quoteAppearsInBody('completely paraphrased text here', body)).toBe(
      false,
    );
    expect(normalizeForQuote('  **Hello**   `World`  ')).toBe('hello world');
  });

  it('searches over budget, falls back to the index, and handles valid/unknown/empty selections', async () => {
    const dir = resolveKnowledgeDir('./knowledge');
    const svc = new KnowledgeService();
    const bundle = svc.load({ dir, strategy: 'auto', budgetTokens: 10 });
    expect(bundle).toBeDefined();
    // Too big to send whole, so it is searched; with no database to search,
    // the model picks from the index instead.
    expect(svc.getStrategy()).toBe('rag');

    let calls = 0;
    const providerValid: AiProvider = {
      name: 'fake',
      model: 'fake-model',
      async completeJson() {
        calls += 1;
        return ok({
          value: { ids: ['account/reset-password', 'does/not-exist'] },
          usage: { inputTokens: 50, outputTokens: 10 },
        });
      },
      async completeText() {
        return ok({ text: '', usage: { inputTokens: 0, outputTokens: 0 } });
      },
    };

    const selected = await svc.contextFor(
      'How do I reset my password?',
      providerValid,
      // Smaller than the bundle, so sending all of it is not an option.
      1000,
    );
    expect(calls).toBe(1);
    expect(selected.isOk()).toBe(true);
    if (selected.isOk()) {
      expect(selected.value.strategy).toBe('index');
      expect(selected.value.concepts.map((c) => c.id)).toContain(
        'account/reset-password',
      );
      expect(selected.value.concepts.map((c) => c.id)).not.toContain(
        'does/not-exist',
      );
    }

    const providerEmpty: AiProvider = {
      ...providerValid,
      async completeJson() {
        return ok({
          value: { ids: [] },
          usage: { inputTokens: 50, outputTokens: 5 },
        });
      },
    };
    const emptyRes = await svc.contextFor(
      'What is the weather?',
      providerEmpty,
      1000,
    );
    expect(emptyRes.isOk()).toBe(true);
    if (emptyRes.isOk()) {
      expect(emptyRes.value.concepts).toEqual([]);
    }
  });
});
