import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ok, type AppError, type Result } from '@support-system/result';
import type { AiProvider, AiUsage } from '@/ai/provider.js';
import config from '@/config/environment.js';
import {
  createArticleRetriever,
  type ArticleRetriever,
} from '@/retrieval/articles.js';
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
  /** What the selection call cost, when the strategy makes one. */
  usage?: AiUsage;
}

export interface KnowledgeServiceOptions {
  retriever?: ArticleRetriever;
}

/** Articles retrieval puts in a prompt. */
const RETRIEVE_LIMIT = 3;

export class KnowledgeService {
  private bundle: KnowledgeBundle | undefined;
  private activeStrategy: KnowledgeStrategy = 'full';
  private readonly retriever: ArticleRetriever;

  constructor(options?: KnowledgeServiceOptions) {
    this.retriever = options?.retriever ?? createArticleRetriever();
  }

  load(options?: {
    dir?: string;
    strategy?: 'auto' | KnowledgeStrategy;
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
    // A bundle too big for the prompt is searched, not sent.
    this.activeStrategy =
      configuredStrategy === 'auto'
        ? loaded.value.totalTokens <= budgetTokens
          ? 'full'
          : 'rag'
        : configuredStrategy;

    appLogger
      .wide('knowledge.load')
      .business('knowledge', {
        status: 'loaded',
        concepts: loaded.value.activeConcepts.length,
        agent_concepts: loaded.value.agentConcepts.length,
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
      (bundle.totalTokens <= config.kb.contextBudgetTokens ? 'full' : 'rag');
  }

  getBundle(): KnowledgeBundle | undefined {
    return this.bundle;
  }

  /** Customer-facing articles: the only ones a chat answer may come from. */
  getActiveConcepts(): readonly KnowledgeConcept[] {
    return this.bundle?.activeConcepts ?? [];
  }

  /** Skills, policies and playbooks. Never pass these to a customer. */
  getAgentConcepts(): readonly KnowledgeConcept[] {
    return this.bundle?.agentConcepts ?? [];
  }

  getStrategy(): KnowledgeStrategy {
    return this.activeStrategy;
  }

  /** Best matches among the customer-facing articles; empty when none fit. */
  async search(
    question: string,
    limit = RETRIEVE_LIMIT,
  ): Promise<Result<KnowledgeConcept[] | null, AppError>> {
    const active = this.getActiveConcepts();
    const found = await this.retriever(
      question,
      active.map((c) => c.id),
      limit,
    );
    if (found.isErr()) return found;
    if (found.value === null) return ok(null);
    const byId = new Map(active.map((c) => [c.id, c]));
    return ok(found.value.ids.flatMap((id) => byId.get(id) ?? []));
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
    const everything = ok({
      concepts: [...active],
      strategy: 'full' as const,
    });

    if (this.activeStrategy === 'rag') {
      const found = await this.search(question);
      if (found.isOk() && found.value !== null) {
        return ok({ concepts: found.value, strategy: 'rag' });
      }
      // Search is down: a slower, costlier answer beats none.
      const total = active.reduce((sum, c) => sum + c.tokens, 0);
      if (total <= budgetTokens || !provider) return everything;
    } else if (this.activeStrategy === 'full' || !provider) {
      return everything;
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
    const { usage } = selectionResult.value;
    const none = ok({
      concepts: [],
      strategy: 'index' as const,
      usage,
    });

    const parsed = selectArticlesSchema.safeParse(selectionResult.value.value);
    if (!parsed.success) {
      return none;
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
      return none;
    }

    const expanded = expandOneHopLinks(selected, active, budgetTokens);
    return ok({
      concepts: expanded,
      strategy: 'index',
      usage,
    });
  }
}

export const knowledgeService = new KnowledgeService();
export default knowledgeService;
