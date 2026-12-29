import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ok, type AppError, type Result } from '@support-system/result';
import type { AiProvider } from '@/ai/provider.js';
import config from '@/config/environment.js';
import appLogger from '@/utils/logger.js';
import { loadBundle } from './bundle.js';
import {
  buildSelectUserPrompt,
  expandOneHopLinks,
  SELECT_ARTICLES_JSON_SCHEMA,
  SELECT_ARTICLES_SYSTEM_PROMPT,
  selectArticlesSchema,
} from './select.js';
import type {
  KnowledgeBundle,
  KnowledgeConcept,
  KnowledgeStrategy,
} from './types.js';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function resolveKnowledgeDir(configuredDir = config.kb.dir): string {
  return resolve(PACKAGE_ROOT, configuredDir);
}

export interface KnowledgeContextResult {
  concepts: KnowledgeConcept[];
  strategy: KnowledgeStrategy;
}

export class KnowledgeService {
  private bundle: KnowledgeBundle | undefined;
  private activeStrategy: KnowledgeStrategy = 'full';

  load(options?: {
    dir?: string;
    strategy?: 'auto' | 'full' | 'index';
    budgetTokens?: number;
  }): KnowledgeBundle | undefined {
    const dir = options?.dir ?? resolveKnowledgeDir();
    const budgetTokens = options?.budgetTokens ?? config.kb.contextBudgetTokens;
    const configuredStrategy = options?.strategy ?? config.kb.strategy;

    const loaded = loadBundle(dir, { budgetTokens });
    if (loaded.isErr()) {
      this.bundle = undefined;
      this.activeStrategy = 'full';
      appLogger
        .wide('knowledge.load')
        .business('knowledge', { status: 'failed', dir })
        .error(loaded.error)
        .emit('error');
      return undefined;
    }

    this.bundle = loaded.value;
    this.activeStrategy =
      configuredStrategy === 'auto'
        ? loaded.value.totalTokens <= budgetTokens
          ? 'full'
          : 'index'
        : configuredStrategy;

    appLogger
      .wide('knowledge.load')
      .business('knowledge', {
        status: 'loaded',
        concepts: loaded.value.activeConcepts.length,
        total_concepts: loaded.value.concepts.length,
        tokens: loaded.value.totalTokens,
        strategy: this.activeStrategy,
        issues: loaded.value.issues.length,
      })
      .outcome('success')
      .emit('info');

    return loaded.value;
  }

  setBundle(bundle: KnowledgeBundle, strategy?: KnowledgeStrategy): void {
    this.bundle = bundle;
    this.activeStrategy =
      strategy ??
      (bundle.totalTokens <= config.kb.contextBudgetTokens ? 'full' : 'index');
  }

  getBundle(): KnowledgeBundle | undefined {
    return this.bundle;
  }

  getActiveConcepts(): readonly KnowledgeConcept[] {
    return this.bundle?.activeConcepts ?? [];
  }

  getStrategy(): KnowledgeStrategy {
    return this.activeStrategy;
  }

  async contextFor(
    question: string,
    provider?: AiProvider,
    budgetTokens = config.kb.contextBudgetTokens,
  ): Promise<Result<KnowledgeContextResult, AppError>> {
    const active = this.getActiveConcepts();
    if (active.length === 0) {
      return ok({ concepts: [], strategy: this.activeStrategy });
    }

    if (this.activeStrategy === 'full' || !provider) {
      return ok({
        concepts: [...active],
        strategy: 'full',
      });
    }

    const selectionResult = await provider.completeJson({
      system: SELECT_ARTICLES_SYSTEM_PROMPT,
      user: buildSelectUserPrompt(active, question),
      schemaName: 'select_articles',
      jsonSchema: SELECT_ARTICLES_JSON_SCHEMA,
      maxTokens: 200,
      temperature: 0,
      timeoutMs: Math.min(config.ai.timeoutMs, 15_000),
    });

    if (selectionResult.isErr()) {
      return selectionResult;
    }

    const parsed = selectArticlesSchema.safeParse(selectionResult.value.value);
    if (!parsed.success) {
      return ok({ concepts: [], strategy: 'index' });
    }

    const byId = new Map(active.map((c) => [c.id, c]));
    const selected: KnowledgeConcept[] = [];
    const seen = new Set<string>();

    for (const id of parsed.data.ids) {
      if (seen.has(id)) continue;
      const concept = byId.get(id);
      if (concept) {
        seen.add(id);
        selected.push(concept);
      }
      if (selected.length >= 3) break;
    }

    if (selected.length === 0) {
      return ok({ concepts: [], strategy: 'index' });
    }

    const expanded = expandOneHopLinks(selected, active, budgetTokens);
    return ok({
      concepts: expanded,
      strategy: 'index',
    });
  }
}

export const knowledgeService = new KnowledgeService();
export default knowledgeService;
