import type {
  ChatRequest,
  ChatResponseData,
  ClassifyTicketRequest,
  ClassifyTicketResponseData,
  GenerateResponseData,
  GenerateResponseRequest,
  SummarizeTicketRequest,
  SummarizeTicketResponseData,
} from '@support-system/contracts';
import {
  and,
  asc,
  eq,
  lte,
  messages,
  sql,
  ticketAiAnalyses,
  ticketSummaries,
  tickets,
  users,
} from '@support-system/db';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import type { KnowledgeService } from '@/knowledge/knowledge.service.js';
import type { KnowledgeConcept } from '@/knowledge/types.js';
import knowledgeServiceSingleton from '@/knowledge/knowledge.service.js';
import type { z } from 'zod';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import config from '@/config/environment.js';
import database from '@/utils/db.js';
import appLogger from '@/utils/logger.js';
import { OpenAiCompatibleProvider } from './openai-compatible.provider.js';
import { buildChatPrompt } from './prompts/chat.js';
import { buildClassifyPrompt } from './prompts/classify.js';
import { buildReplyPrompt } from './prompts/reply.js';
import { createCustomerTools } from './customer-tools.js';
import {
  inventedNumbers,
  unbackedClaims,
  verifiedSources,
} from './grounding.js';
import { createAnswerCache, type AnswerCache } from './answer-cache.js';
import { recordKnowledgeGap } from './gaps.js';
import { prepareText } from './hygiene.js';
import { buildSummaryPrompt } from './prompts/summarize.js';
import { routeQuestion } from './router.js';
import { createDraftTools, pickSkills } from './tools/agent.js';
import { withBudget } from './tools/budget.js';
import { createArticleTools } from './tools/knowledge.js';
import { checkDailyBudget, recordUsage } from './usage.js';
import { hashText } from '@/retrieval/chunker.js';
import { loadReplyContext } from './reply-context.js';
import type { AiProvider, AiUsage } from './provider.js';
import {
  CHAT_JSON_SCHEMA,
  CLASSIFICATION_JSON_SCHEMA,
  DRAFT_JSON_SCHEMA,
  SUMMARY_JSON_SCHEMA,
  summaryOutputSchema,
  chatOutputSchema,
  classificationOutputSchema,
  draftOutputSchema,
  stripHtmlTags,
  toPlainText,
  validateAndSanitizeDraft,
  type ClassificationOutput,
} from './schemas.js';

export const CHAT_FALLBACK_ANSWER =
  "I couldn't find an answer to that in our help articles. You can create a support ticket and our team will help you.";

export const CHAT_NO_TICKETS =
  "You don't have any support tickets yet. You can create one and our team will help you.";

export const CHAT_TICKETS_FOUND =
  "I couldn't work out a full answer, but these are the tickets I found. Open one to see its latest messages.";

export const CHAT_SMALL_TALK =
  'Hello! Ask me how something works, or about the status of one of your tickets.';

/** Lookups one answer may make, and the rounds they may take. */
const MAX_TOOL_CALLS = 4;
const MAX_TOOL_STEPS = 2;
/** New messages a summary update reads at most. */
const SUMMARY_MESSAGES = 20;

/** Where an answer is, for a caller that shows progress. */
export type AiStage = 'searching' | 'writing' | 'looking_up' | 'checking';

/** All attempts together: longer than this and people have stopped waiting. */
const TOTAL_BUDGET_MS = 45_000;

/** Time for the next call: its own limit, or what is left of the budget. */
function timeLeft(startMs: number): number {
  const left = startMs + TOTAL_BUDGET_MS - Date.now();
  return Math.max(1, Math.min(config.ai.timeoutMs, left));
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
    .join('; ');
}

export interface AiCallOptions {
  /** Aborted when nobody is waiting for the answer any more. */
  signal?: AbortSignal;
  actor?: AuthenticatedUser;
  onStage?: (stage: AiStage) => void;
}

export interface AiServiceOptions {
  provider?: AiProvider;
  knowledge?: KnowledgeService;
  /** Null turns answer caching off. */
  cache?: AnswerCache | null;
  /** False keeps evaluation runs out of the usage and knowledge-gap tables. */
  telemetry?: boolean;
}

const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const PRINTED_ID = new RegExp(
  `\\s*\\((?:[^()]*?\\b)?${UUID}\\)|(?:\\s*\\bid:)?\\s*\\b${UUID}\\b`,
  'gi',
);

/** Models print the lookup id beside the subject, despite being told not to. */
function withoutIds(text: string): string {
  return text.replace(PRINTED_ID, '');
}

function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
  };
}

function extractFirstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0];
  return first && first.length > 0 ? first : 'there';
}

export class AiService {
  private readonly injectedProvider?: AiProvider;
  private cachedProvider?: OpenAiCompatibleProvider;
  private readonly knowledge: KnowledgeService;
  private readonly cache: AnswerCache | null;
  private readonly record: typeof recordUsage;
  private readonly noteGap: typeof recordKnowledgeGap;

  constructor(options?: AiServiceOptions) {
    this.injectedProvider = options?.provider;
    this.knowledge = options?.knowledge ?? knowledgeServiceSingleton;
    this.cache =
      options?.cache !== undefined
        ? options.cache
        : config.ai.cacheEnabled
          ? createAnswerCache()
          : null;
    const silent = async () => {};
    this.record = options?.telemetry === false ? silent : recordUsage;
    this.noteGap = options?.telemetry === false ? silent : recordKnowledgeGap;
  }

  private resolveProvider(): Result<AiProvider, AppError> {
    if (this.injectedProvider) {
      return ok(this.injectedProvider);
    }
    if (!config.ai.enabled) {
      return err(
        AppErrors.externalService('ai', 'AI features are disabled', {
          statusCode: 503,
        }),
      );
    }
    const { apiKey, baseUrl, model, extraBody } = config.ai;
    if (!apiKey || !baseUrl || !model) {
      return err(
        AppErrors.externalService('ai', 'AI is not configured', {
          statusCode: 503,
        }),
      );
    }
    this.cachedProvider ??= new OpenAiCompatibleProvider({
      apiKey,
      baseUrl,
      model,
      extraBody,
    });
    return ok(this.cachedProvider);
  }

  private async runClassificationModel(
    provider: AiProvider,
    subject: string,
    description: string,
  ): Promise<
    Result<
      { output: ClassificationOutput; usage: AiUsage; attempts: number },
      AppError
    >
  > {
    const start = Date.now();
    let totalUsage: AiUsage = { inputTokens: 0, outputTokens: 0 };
    let correctionHint: string | undefined;

    const input = {
      subject,
      description,
      concepts: this.knowledge.getActiveConcepts(),
    };
    // What numbers are checked against: never the retry hint, which repeats
    // the invented one.
    const given = buildClassifyPrompt(input).user;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const prompt = buildClassifyPrompt({ ...input, correctionHint });

      const call = await provider.completeJson({
        system: prompt.system,
        user: prompt.user,
        schemaName: 'submit_classification',
        jsonSchema: CLASSIFICATION_JSON_SCHEMA,
        maxTokens: 500,
        temperature: 0.2,
        timeoutMs: timeLeft(start),
      });

      if (call.isErr()) {
        return call;
      }

      totalUsage = addUsage(totalUsage, call.value.usage);
      const parsed = classificationOutputSchema.safeParse(call.value.value);
      if (parsed.success) {
        const sanitized: ClassificationOutput = {
          category: parsed.data.category,
          priority: parsed.data.priority,
          summary: stripHtmlTags(parsed.data.summary).slice(0, 400),
          suggestedResolution: stripHtmlTags(
            parsed.data.suggestedResolution,
          ).slice(0, 1200),
          sentiment: parsed.data.sentiment,
        };
        const invented = inventedNumbers(sanitized.summary, [given]);
        if (invented.length > 0) {
          correctionHint = `the summary has numbers that are not in the ticket: ${invented.join(', ')}`;
          continue;
        }
        if (
          sanitized.summary.length > 0 &&
          sanitized.suggestedResolution.length > 0
        ) {
          return ok({
            output: sanitized,
            usage: totalUsage,
            attempts: attempt,
          });
        }
        correctionHint =
          'summary and suggestedResolution must be non-empty plain text';
      } else {
        correctionHint = describeIssues(parsed.error);
      }
    }

    return err(
      AppErrors.externalService(
        provider.name,
        'The AI returned an unusable response. Please try again.',
        { statusCode: 502 },
      ),
    );
  }

  async classifyTicket(
    actor: AuthenticatedUser,
    input: ClassifyTicketRequest,
  ): Promise<Result<ClassifyTicketResponseData, AppError>> {
    const start = Date.now();
    const providerResult = this.resolveProvider();
    if (providerResult.isErr()) {
      return providerResult;
    }
    const provider = providerResult.value;

    const budget = await checkDailyBudget(actor.id);
    if (budget.isErr()) {
      return budget;
    }

    let subject: string;
    let description: string;
    let ticketId: string | undefined;
    const requestedAt = new Date();

    if ('ticketId' in input) {
      ticketId = input.ticketId;
      const visibility =
        actor.role === 'agent' ? undefined : eq(tickets.customerId, actor.id);

      const ticketLookup = await database.query(
        async (client) =>
          client
            .select({
              id: tickets.id,
              subject: tickets.subject,
              description: tickets.description,
            })
            .from(tickets)
            .where(and(eq(tickets.id, input.ticketId), visibility))
            .limit(1),
        'ai.classify.find_ticket',
      );

      if (ticketLookup.isErr()) {
        return ticketLookup;
      }

      const row = ticketLookup.value[0];
      if (!row) {
        return err(AppErrors.notFound('Ticket', input.ticketId));
      }

      subject = row.subject;
      description = row.description;
    } else {
      subject = input.subject;
      description = input.description;
    }

    const classified = await this.runClassificationModel(
      provider,
      subject,
      description,
    );

    if (classified.isErr()) {
      appLogger.current().business('ai', {
        feature: 'classify',
        model: provider.model,
        latency_ms: Date.now() - start,
        outcome: 'error',
      });
      return classified;
    }

    const { output, usage, attempts } = classified.value;
    await this.record({
      feature: 'classify',
      model: provider.model,
      userId: actor.id,
      usage,
      latencyMs: Date.now() - start,
      outcome: 'ok',
    });
    let persisted = false;

    if (ticketId) {
      const saved = await this.saveAnalysis(
        ticketId,
        output,
        provider.model,
        requestedAt,
      );

      if (saved.isErr()) {
        return saved;
      }
      persisted = saved.value;
    }

    appLogger.current().business('ai', {
      feature: 'classify',
      model: provider.model,
      latency_ms: Date.now() - start,
      attempts,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      persisted,
      outcome: 'ok',
    });

    // Customers receive only category and priority (summary/resolution are agent-only).
    if (actor.role === 'customer') {
      return ok({
        category: output.category,
        priority: output.priority,
      });
    }

    return ok({
      category: output.category,
      priority: output.priority,
      summary: output.summary,
      suggestedResolution: output.suggestedResolution,
      ...(output.sentiment ? { sentiment: output.sentiment } : {}),
      persisted,
    });
  }

  /**
   * Classifies a stored ticket and saves the analysis. Resolves to false when
   * the ticket no longer exists.
   */
  async analyseStoredTicket(
    ticketId: string,
  ): Promise<Result<boolean, AppError>> {
    const providerResult = this.resolveProvider();
    if (providerResult.isErr()) {
      return providerResult;
    }

    const start = Date.now();
    const requestedAt = new Date();
    const lookup = await database.query(
      async (client) =>
        client
          .select({
            subject: tickets.subject,
            description: tickets.description,
          })
          .from(tickets)
          .where(eq(tickets.id, ticketId))
          .limit(1),
      'ai.classify.find_ticket',
    );
    if (lookup.isErr()) {
      return lookup;
    }
    const ticket = lookup.value[0];
    if (!ticket) {
      return ok(false);
    }

    const classified = await this.runClassificationModel(
      providerResult.value,
      ticket.subject,
      ticket.description,
    );
    if (classified.isErr()) {
      return classified;
    }
    const { output, usage, attempts } = classified.value;
    appLogger.current().business('ai', {
      model: providerResult.value.model,
      attempts,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
    });
    await this.record({
      feature: 'classify',
      model: providerResult.value.model,
      usage,
      latencyMs: Date.now() - start,
      outcome: 'ok',
    });
    return this.saveAnalysis(
      ticketId,
      output,
      providerResult.value.model,
      requestedAt,
    );
  }

  /** Two runs can overlap; the one that read the ticket last wins. */
  private saveAnalysis(
    ticketId: string,
    output: ClassificationOutput,
    model: string,
    requestedAt: Date,
  ): Promise<Result<boolean, AppError>> {
    const analysis = {
      ...output,
      sentiment: output.sentiment ?? null,
      model,
      requestedAt,
      createdAt: new Date(),
    };
    return database.tx(async (tx) => {
      const [ticket] = await tx
        .select({ id: tickets.id })
        .from(tickets)
        .where(eq(tickets.id, ticketId))
        .for('key share')
        .limit(1);
      if (!ticket) return false;

      await tx
        .insert(ticketAiAnalyses)
        .values({ ticketId, ...analysis })
        .onConflictDoUpdate({
          target: ticketAiAnalyses.ticketId,
          set: analysis,
          setWhere: lte(ticketAiAnalyses.requestedAt, requestedAt),
        });
      return true;
    }, 'ai.classify.save_analysis');
  }

  async generateResponse(
    input: GenerateResponseRequest,
    options: AiCallOptions = {},
  ): Promise<Result<GenerateResponseData, AppError>> {
    const start = Date.now();
    const providerResult = this.resolveProvider();
    if (providerResult.isErr()) {
      return providerResult;
    }
    const provider = providerResult.value;

    if (options.actor) {
      const budget = await checkDailyBudget(options.actor.id);
      if (budget.isErr()) {
        return budget;
      }
    }

    const lookup = await database.query(
      async (client) => loadReplyContext(client, input.ticketId),
      'ai.generate_response.load_ticket',
    );
    if (lookup.isErr()) {
      return lookup;
    }
    if (!lookup.value) {
      return err(AppErrors.notFound('Ticket', input.ticketId));
    }
    const { ticket, ...context } = lookup.value;

    options.onStage?.('searching');
    const kbContext = await this.knowledge.contextFor(
      `${ticket.subject}\n${ticket.description}`,
      provider,
    );
    if (kbContext.isErr()) {
      return kbContext;
    }
    const { concepts, strategy } = kbContext.value;

    const agentConcepts = this.knowledge.getAgentConcepts();
    const styleGuide = agentConcepts.filter((c) => c.type === 'Style Guide');
    const guidance = agentConcepts.filter((c) => c.type !== 'Style Guide');

    let usage: AiUsage = kbContext.value.usage ?? {
      inputTokens: 0,
      outputTokens: 0,
    };
    const latestFromCustomer = context.publicMessages.findLast(
      (m) => m.role === 'customer',
    );
    const skills = pickSkills(
      `${ticket.subject}\n${ticket.description}\n${latestFromCustomer?.message ?? ''}`,
      guidance,
    );
    const agentWords = [
      ...context.publicMessages
        .filter((m) => m.role === 'agent')
        .map((m) => m.message),
      input.instructions ?? '',
    ];
    /** A usable draft whose claims the agent has to check. */
    let flagged: GenerateResponseData | undefined;

    let correctionHint: string | undefined;
    let toolsUsed: string[] = [];
    const finish = async (attempts: number, outcome: string) => {
      appLogger.current().business('ai', {
        feature: 'generate_response',
        ticket_id: input.ticketId,
        model: provider.model,
        strategy,
        latency_ms: Date.now() - start,
        attempts,
        tools: toolsUsed,
        input_tokens: usage.inputTokens,
        output_tokens: usage.outputTokens,
        outcome,
      });
      await this.record({
        feature: 'draft',
        model: provider.model,
        userId: options.actor?.id,
        usage,
        latencyMs: Date.now() - start,
        outcome,
      });
    };

    const promptInput = {
      tone: input.tone,
      concepts,
      styleGuide,
      guidance,
      skills,
      customerFirstName: extractFirstName(ticket.customerName),
      ticket,
      ...context,
      instructions: input.instructions,
    };
    // Numbers are checked against this, not against a prompt with a retry hint.
    const given = buildReplyPrompt(promptInput).user;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const prompt = buildReplyPrompt({ ...promptInput, correctionHint });
      const access = createDraftTools({
        ticket: { id: input.ticketId, ...ticket },
        guides: guidance,
      });
      const budgeted = withBudget(access.tools, MAX_TOOL_CALLS, () =>
        options.onStage?.('looking_up'),
      );

      options.onStage?.('writing');
      const call = await provider.completeJson({
        ...prompt,
        schemaName: 'submit_draft',
        jsonSchema: DRAFT_JSON_SCHEMA,
        tools: budgeted.tools,
        maxToolSteps: MAX_TOOL_STEPS,
        maxTokens: 600,
        temperature: 0.5,
        timeoutMs: timeLeft(start),
        signal: options.signal,
      });
      toolsUsed = budgeted.calls;
      if (call.isErr()) {
        await finish(attempt, 'error');
        return flagged ? ok(flagged) : call;
      }

      options.onStage?.('checking');
      usage = addUsage(usage, call.value.usage);
      const parsed = draftOutputSchema.safeParse(call.value.value);
      if (!parsed.success) {
        correctionHint = describeIssues(parsed.error);
        continue;
      }

      const checked = validateAndSanitizeDraft(parsed.data.reply);
      const loaded = [...access.loaded.values()];
      // Past tickets are deliberately not a source: their numbers are other
      // customers' numbers.
      const invented = checked.ok
        ? inventedNumbers(checked.draft, [
            given,
            ...loaded.map((guide) => guide.body),
          ])
        : [];
      if (invented.length > 0) {
        correctionHint = `these numbers are not in the ticket or the articles: ${invented.join(', ')}`;
        continue;
      }
      if (checked.ok) {
        const used = new Set(parsed.data.articleIds);
        const followed = new Map(
          [...skills, ...loaded].map((guide) => [guide.id, guide.title]),
        );
        const result: GenerateResponseData = {
          draft: checked.draft,
          model: provider.model,
          usedArticleIds: concepts
            .map((concept) => concept.id)
            .filter((id) => used.has(id)),
          guidance: [...followed].map(([id, title]) => ({ id, title })),
          similarTickets: access.similar,
        };
        const claims = unbackedClaims(checked.draft, agentWords);
        if (claims.length === 0) {
          await finish(attempt, 'ok');
          return ok(result);
        }
        flagged = {
          ...result,
          reviewNotes: claims.map(
            (claim) =>
              `"${claim}" is not backed by any agent message. Check it before sending.`,
          ),
        };
        correctionHint = `it says "${claims.join('", "')}", which no agent has said. Say the team will check instead`;
        continue;
      }
      correctionHint = checked.reason;
    }

    if (flagged) {
      await finish(2, 'needs_review');
      return ok(flagged);
    }
    await finish(2, 'invalid_output');
    return err(
      AppErrors.externalService(
        provider.name,
        'The AI returned an unusable response. Please try again.',
        { statusCode: 502 },
      ),
    );
  }

  /**
   * Keeps a short summary of a ticket. Nothing new since the last one means no
   * model call; otherwise only the new messages are sent. Internal notes are
   * never included.
   */
  async summarizeTicket(
    actor: AuthenticatedUser,
    input: SummarizeTicketRequest,
  ): Promise<Result<SummarizeTicketResponseData, AppError>> {
    const start = Date.now();
    const lookup = await database.query(async (client) => {
      const [ticket] = await client
        .select({
          subject: tickets.subject,
          description: tickets.description,
        })
        .from(tickets)
        .where(eq(tickets.id, input.ticketId))
        .limit(1);
      if (!ticket) return null;
      const [previous] = await client
        .select()
        .from(ticketSummaries)
        .where(eq(ticketSummaries.ticketId, input.ticketId))
        .limit(1);
      const through = previous?.summarizedThrough;
      const fresh = await client
        .select({
          message: messages.message,
          role: users.role,
          createdAt: messages.createdAt,
          // Full precision: a Date would drop the microseconds and re-read it.
          at: sql<string>`${messages.createdAt}::text`,
        })
        .from(messages)
        .innerJoin(users, eq(messages.senderId, users.id))
        .where(
          and(
            eq(messages.ticketId, input.ticketId),
            eq(messages.isInternal, false),
            through
              ? sql`${messages.createdAt} > ${through}::timestamptz`
              : undefined,
          ),
        )
        .orderBy(asc(messages.createdAt), asc(messages.id))
        .limit(SUMMARY_MESSAGES);
      return { ticket, previous, fresh };
    }, 'ai.summarize.load');
    if (lookup.isErr()) {
      return lookup;
    }
    if (!lookup.value) {
      return err(AppErrors.notFound('Ticket', input.ticketId));
    }
    const { ticket, previous, fresh } = lookup.value;

    if (previous && fresh.length === 0) {
      return ok({
        summary: previous.summary,
        messageCount: previous.messageCount,
        newMessages: 0,
        updatedAt: previous.updatedAt.toISOString(),
      });
    }

    const providerResult = this.resolveProvider();
    if (providerResult.isErr()) {
      return providerResult;
    }
    const provider = providerResult.value;
    const budget = await checkDailyBudget(actor.id);
    if (budget.isErr()) {
      return budget;
    }

    let usage: AiUsage = { inputTokens: 0, outputTokens: 0 };
    let correctionHint: string | undefined;
    const finish = async (outcome: string) => {
      appLogger.current().business('ai', {
        feature: 'summarize',
        ticket_id: input.ticketId,
        model: provider.model,
        new_messages: fresh.length,
        latency_ms: Date.now() - start,
        input_tokens: usage.inputTokens,
        output_tokens: usage.outputTokens,
        outcome,
      });
      await this.record({
        feature: 'summarize',
        model: provider.model,
        userId: actor.id,
        usage,
        latencyMs: Date.now() - start,
        outcome,
      });
    };

    const promptInput = {
      ticket,
      previousSummary: previous?.summary,
      messages: fresh,
    };
    const given = buildSummaryPrompt(promptInput).user;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const prompt = buildSummaryPrompt({ ...promptInput, correctionHint });
      const call = await provider.completeJson({
        ...prompt,
        schemaName: 'submit_summary',
        jsonSchema: SUMMARY_JSON_SCHEMA,
        maxTokens: 300,
        temperature: 0.2,
        timeoutMs: timeLeft(start),
      });
      if (call.isErr()) {
        await finish('error');
        return call;
      }
      usage = addUsage(usage, call.value.usage);
      const parsed = summaryOutputSchema.safeParse(call.value.value);
      if (!parsed.success) {
        correctionHint = describeIssues(parsed.error);
        continue;
      }
      const summary = toPlainText(parsed.data.summary);
      const invented = inventedNumbers(summary, [given]);
      if (!summary || invented.length > 0) {
        correctionHint = `use only facts from the input; not found there: ${invented.join(', ') || 'any text'}`;
        continue;
      }

      const messageCount = (previous?.messageCount ?? 0) + fresh.length;
      const row = {
        summary,
        summarizedThrough:
          fresh.at(-1)?.at ?? previous?.summarizedThrough ?? null,
        messageCount,
        model: provider.model,
        updatedAt: new Date(),
      };
      const saved = await database.query(
        (client) =>
          client
            .insert(ticketSummaries)
            .values({ ticketId: input.ticketId, ...row })
            .onConflictDoUpdate({
              target: ticketSummaries.ticketId,
              set: row,
            }),
        'ai.summarize.save',
      );
      if (saved.isErr()) {
        return saved;
      }
      await finish('ok');
      return ok({
        summary,
        messageCount,
        newMessages: fresh.length,
        updatedAt: row.updatedAt.toISOString(),
      });
    }

    await finish('invalid_output');
    return err(
      AppErrors.externalService(
        provider.name,
        'The AI returned an unusable response. Please try again.',
        { statusCode: 502 },
      ),
    );
  }

  /** Changes when an article or the model does, so old answers are dropped. */
  private bundleHash(model: string): string {
    return hashText(
      model,
      ...this.knowledge
        .getActiveConcepts()
        .map((c) => `${c.id}:${c.isStale}:${c.body}`),
    );
  }

  /**
   * Answers from the knowledge base. When `options.actor` is a customer the
   * model may also look up that customer's own tickets, read-only.
   */
  async answerQuestion(
    input: ChatRequest,
    options: AiCallOptions = {},
  ): Promise<Result<ChatResponseData, AppError>> {
    const start = Date.now();
    const fallback: ChatResponseData = {
      answered: false,
      answer: CHAT_FALLBACK_ANSWER,
      sources: [],
    };
    const userId = options.actor?.id;
    let usage: AiUsage = { inputTokens: 0, outputTokens: 0 };
    let strategy: string = this.knowledge.getStrategy();
    let model: string | undefined;
    const finish = async (
      outcome: string,
      extra: Record<string, unknown> = {},
      cached = false,
    ) => {
      appLogger.current().business('ai', {
        feature: 'chat',
        ...(model ? { model } : {}),
        strategy,
        latency_ms: Date.now() - start,
        input_tokens: usage.inputTokens,
        output_tokens: usage.outputTokens,
        outcome,
        ...extra,
      });
      await this.record({
        feature: 'chat',
        model: model ?? 'none',
        userId,
        usage,
        latencyMs: Date.now() - start,
        outcome,
        cached,
      });
    };

    const route = routeQuestion(input.message);
    // Saying hello costs nothing.
    if (route === 'small_talk') {
      await finish('small_talk');
      return ok({ answered: true, answer: CHAT_SMALL_TALK, sources: [] });
    }

    // No active articles in bundle -> immediate fallback without touching the AI provider.
    if (this.knowledge.getActiveConcepts().length === 0) {
      await finish('empty_bundle_fallback');
      return ok(fallback);
    }

    const providerResult = this.resolveProvider();
    if (providerResult.isErr()) {
      return providerResult;
    }
    const provider = providerResult.value;
    model = provider.model;

    const customer =
      options.actor?.role === 'customer' ? options.actor : undefined;
    const ownTickets = route === 'own_tickets' && customer !== undefined;

    // Only a question that stands alone and carries no personal detail can
    // share an answer with someone else.
    const cacheKey =
      this.cache &&
      !ownTickets &&
      input.history.length === 0 &&
      !/\d/.test(input.message) &&
      prepareText(input.message, 1000) === input.message.trim()
        ? {
            bundleHash: this.bundleHash(provider.model),
            question: input.message,
          }
        : undefined;
    if (cacheKey) {
      const stored = await this.cache?.find(cacheKey);
      if (stored) {
        await finish('cache_hit', {}, true);
        return ok(stored);
      }
    }

    if (userId) {
      const budget = await checkDailyBudget(userId);
      if (budget.isErr()) {
        return budget;
      }
    }

    // A question about the customer's own tickets needs no articles up front.
    let concepts: KnowledgeConcept[] = [];
    if (!ownTickets) {
      options.onStage?.('searching');
      // A short follow-up ("and by email?") only makes sense with what came before.
      const previous =
        input.message.length < 25
          ? input.history.findLast((entry) => entry.role === 'user')
          : undefined;
      const kbContext = await this.knowledge.contextFor(
        previous ? `${previous.content}\n${input.message}` : input.message,
        provider,
      );
      if (kbContext.isErr()) {
        return kbContext;
      }
      concepts = kbContext.value.concepts;
      strategy = kbContext.value.strategy;
      usage = addUsage(usage, kbContext.value.usage ?? usage);
      if (concepts.length === 0 && !customer) {
        await finish('no_selection_fallback');
        await this.noteGap(input.message);
        return ok(fallback);
      }
    } else {
      strategy = 'tickets_only';
    }
    // With the whole bundle in the prompt there is nothing left to search.
    const canSearch = strategy !== 'full';

    let correctionHint: string | undefined;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const access = customer ? createCustomerTools(customer) : undefined;
      const articles = canSearch
        ? createArticleTools(this.knowledge)
        : undefined;
      const offered = { ...access?.tools, ...articles?.tools };
      const budgeted =
        Object.keys(offered).length > 0
          ? withBudget(offered, MAX_TOOL_CALLS, () =>
              options.onStage?.('looking_up'),
            )
          : undefined;

      options.onStage?.('writing');
      const call = await provider.completeJson({
        ...buildChatPrompt({
          concepts,
          message: input.message,
          history: input.history,
          canReadTickets: Boolean(access),
          canSearch,
          correctionHint,
        }),
        schemaName: 'submit_answer',
        jsonSchema: CHAT_JSON_SCHEMA,
        tools: budgeted?.tools,
        maxToolSteps: MAX_TOOL_STEPS,
        maxTokens: 500,
        temperature: 0.2,
        timeoutMs: timeLeft(start),
        signal: options.signal,
      });
      if (call.isErr()) {
        await finish('error', { attempts: attempt });
        return call;
      }

      options.onStage?.('checking');
      usage = addUsage(usage, call.value.usage);
      const lookups = access?.lookups;
      const details = {
        attempts: attempt,
        lookups: lookups?.shown.length ?? 0,
        tools: budgeted?.calls ?? [],
      };
      const parsed = chatOutputSchema.safeParse(call.value.value);
      if (!parsed.success) {
        correctionHint = describeIssues(parsed.error);
        continue;
      }

      const data = parsed.data;
      // What the model may quote: the prompt's articles and those it opened.
      const available = [
        ...new Map(
          [...concepts, ...(articles?.read.values() ?? [])].map((c) => [
            c.id,
            c,
          ]),
        ).values(),
      ];
      const sources = verifiedSources(data.sourceIds, data.evidence, available);
      // The model looked and there is nothing: a fact, so not left to its wording.
      if (lookups?.noTickets && sources.length === 0) {
        await finish('no_tickets', details);
        return ok({ ...fallback, answered: true, answer: CHAT_NO_TICKETS });
      }
      // The model looks tickets up only when asked about them, so what it found
      // is worth more to the customer than "I don't know".
      const found = [...(lookups?.tickets.values() ?? [])].slice(0, 4);
      if (!data.answered && found.length > 0) {
        await finish('tickets_only', details);
        return ok({
          answered: true,
          answer: CHAT_TICKETS_FOUND,
          sources: [],
          tickets: found,
        });
      }
      if (!data.answered) {
        await finish('unanswerable', details);
        if (!ownTickets) await this.noteGap(input.message);
        return ok(fallback);
      }

      const answer = withoutIds(toPlainText(data.answer)).trim();
      // Status and subject come from the lookup, never from the model.
      const mentioned = [...new Set(data.ticketIds ?? [])].flatMap(
        (id) => lookups?.tickets.get(id) ?? [],
      );
      if (!answer || (sources.length === 0 && mentioned.length === 0)) {
        correctionHint =
          'answered=true needs a non-empty answer and either a cited article with words quoted exactly from it, or the id of a ticket you looked up; otherwise reply answered=false';
        continue;
      }
      const invented = inventedNumbers(
        answer,
        [
          input.message,
          ...sources.map((concept) => concept.body),
          ...(lookups?.shown ?? []),
        ],
        lookups?.tickets.size,
      );
      if (invented.length > 0) {
        correctionHint = `these numbers are not in your sources: ${invented.join(', ')}`;
        continue;
      }

      await finish('answered', details);
      const response: ChatResponseData = {
        answered: true,
        answer,
        sources: sources.map(({ id, title }) => ({ id, title })),
        ...(mentioned.length > 0 ? { tickets: mentioned } : {}),
      };
      // Anything built on a ticket lookup belongs to one customer only.
      if (cacheKey && sources.length > 0 && !lookups?.shown.length) {
        await this.cache?.save(cacheKey, response);
      }
      return ok(response);
    }

    // Still ungrounded or invalid after the retry: never guess.
    await finish('grounding_fallback', { attempts: 2 });
    if (!ownTickets) await this.noteGap(input.message);
    return ok(fallback);
  }
}

export const aiService = new AiService();
export default aiService;
