import type {
  ChatRequest,
  ChatResponseData,
  ChatSourceDto,
  ClassifyTicketRequest,
  ClassifyTicketResponseData,
  GenerateResponseData,
  GenerateResponseRequest,
} from '@support-system/contracts';
import {
  and,
  desc,
  eq,
  messages,
  ticketAiAnalyses,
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
import knowledgeServiceSingleton from '@/knowledge/knowledge.service.js';
import { quoteAppearsInBody } from '@/knowledge/context.js';
import type { KnowledgeConcept, KnowledgeStrategy } from '@/knowledge/types.js';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import config from '@/config/environment.js';
import database from '@/utils/db.js';
import appLogger from '@/utils/logger.js';
import { OpenAiCompatibleProvider } from './openai-compatible.provider.js';
import { buildChatPrompt } from './prompts/chat.js';
import { buildClassifyPrompt } from './prompts/classify.js';
import { buildReplyPrompt, type ReplyPromptMessage } from './prompts/reply.js';
import type { AiProvider, AiUsage } from './provider.js';
import {
  CHAT_JSON_SCHEMA,
  CLASSIFICATION_JSON_SCHEMA,
  chatOutputSchema,
  classificationOutputSchema,
  stripHtmlTags,
  validateAndSanitizeDraft,
  type ClassificationOutput,
} from './schemas.js';

export const CHAT_FALLBACK_ANSWER =
  "I couldn't find an answer to that in our help articles. You can create a support ticket and our team will help you.";

export interface AiServiceOptions {
  provider?: AiProvider;
  knowledge?: KnowledgeService;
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

  constructor(options?: AiServiceOptions) {
    this.injectedProvider = options?.provider;
    this.knowledge = options?.knowledge ?? knowledgeServiceSingleton;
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
    let totalUsage: AiUsage = { inputTokens: 0, outputTokens: 0 };
    let correctionHint: string | undefined;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const prompt = buildClassifyPrompt({
        subject,
        description,
        correctionHint,
      });

      const call = await provider.completeJson({
        system: prompt.system,
        user: prompt.user,
        schemaName: 'submit_classification',
        jsonSchema: CLASSIFICATION_JSON_SCHEMA,
        maxTokens: 500,
        temperature: 0.2,
        timeoutMs: config.ai.timeoutMs,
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
        };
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
        correctionHint = parsed.error.issues
          .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
          .join('; ');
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

    let subject: string;
    let description: string;
    let ticketId: string | undefined;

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
    let persisted = false;

    if (ticketId) {
      const saved = await database.tx(async (tx) => {
        await tx
          .insert(ticketAiAnalyses)
          .values({
            ticketId,
            category: output.category,
            priority: output.priority,
            summary: output.summary,
            suggestedResolution: output.suggestedResolution,
            model: provider.model,
          })
          .onConflictDoUpdate({
            target: ticketAiAnalyses.ticketId,
            set: {
              category: output.category,
              priority: output.priority,
              summary: output.summary,
              suggestedResolution: output.suggestedResolution,
              model: provider.model,
              createdAt: new Date(),
            },
          });
      }, 'ai.classify.upsert_analysis');

      if (saved.isErr()) {
        return saved;
      }
      persisted = true;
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
      persisted,
    });
  }

  async classifyTicketInBackground(
    ticketId: string,
    subject: string,
    description: string,
  ): Promise<void> {
    const start = Date.now();
    const providerResult = this.resolveProvider();
    if (providerResult.isErr()) {
      appLogger
        .wide('ai.classify.background')
        .business('ai', {
          feature: 'classify',
          ticket_id: ticketId,
          outcome: 'skipped',
          reason: providerResult.error.message,
        })
        .emit('info');
      return;
    }

    const provider = providerResult.value;
    const classified = await this.runClassificationModel(
      provider,
      subject,
      description,
    );

    if (classified.isErr()) {
      appLogger
        .wide('ai.classify.background')
        .business('ai', {
          feature: 'classify',
          ticket_id: ticketId,
          model: provider.model,
          latency_ms: Date.now() - start,
          outcome: 'error',
        })
        .error(classified.error)
        .emit('error');
      return;
    }

    const { output, usage, attempts } = classified.value;
    const saved = await database.tx(async (tx) => {
      await tx
        .insert(ticketAiAnalyses)
        .values({
          ticketId,
          category: output.category,
          priority: output.priority,
          summary: output.summary,
          suggestedResolution: output.suggestedResolution,
          model: provider.model,
        })
        .onConflictDoUpdate({
          target: ticketAiAnalyses.ticketId,
          set: {
            category: output.category,
            priority: output.priority,
            summary: output.summary,
            suggestedResolution: output.suggestedResolution,
            model: provider.model,
            createdAt: new Date(),
          },
        });
    }, 'ai.classify.background.upsert');

    if (saved.isErr()) {
      appLogger
        .wide('ai.classify.background')
        .business('ai', {
          feature: 'classify',
          ticket_id: ticketId,
          model: provider.model,
          latency_ms: Date.now() - start,
          outcome: 'db_error',
        })
        .error(saved.error)
        .emit('error');
      return;
    }

    appLogger
      .wide('ai.classify.background')
      .business('ai', {
        feature: 'classify',
        ticket_id: ticketId,
        model: provider.model,
        latency_ms: Date.now() - start,
        attempts,
        input_tokens: usage.inputTokens,
        output_tokens: usage.outputTokens,
        outcome: 'ok',
      })
      .outcome('success')
      .emit('info');
  }

  async generateResponse(
    input: GenerateResponseRequest,
  ): Promise<Result<GenerateResponseData, AppError>> {
    const start = Date.now();
    const providerResult = this.resolveProvider();
    if (providerResult.isErr()) {
      return providerResult;
    }
    const provider = providerResult.value;

    const lookup = await database.query(async (client) => {
      const [ticketRow] = await client
        .select({
          id: tickets.id,
          subject: tickets.subject,
          description: tickets.description,
          category: tickets.category,
          priority: tickets.priority,
          status: tickets.status,
          customerName: users.name,
        })
        .from(tickets)
        .innerJoin(users, eq(tickets.customerId, users.id))
        .where(eq(tickets.id, input.ticketId))
        .limit(1);

      if (!ticketRow) {
        return null;
      }

      // Strictly exclude internal notes in SQL so they can NEVER enter the draft prompt.
      const recentPublic = await client
        .select({
          message: messages.message,
          senderRole: users.role,
        })
        .from(messages)
        .innerJoin(users, eq(messages.senderId, users.id))
        .where(
          and(
            eq(messages.ticketId, input.ticketId),
            eq(messages.isInternal, false),
          ),
        )
        .orderBy(desc(messages.createdAt))
        .limit(10);

      const orderedPublic: ReplyPromptMessage[] = recentPublic
        .reverse()
        .map((m) => ({
          role: m.senderRole,
          message: m.message,
        }));

      return { ticket: ticketRow, publicMessages: orderedPublic };
    }, 'ai.generate_response.load_ticket');

    if (lookup.isErr()) {
      return lookup;
    }
    if (!lookup.value) {
      return err(AppErrors.notFound('Ticket', input.ticketId));
    }

    const { ticket, publicMessages } = lookup.value;
    const kbContext = await this.knowledge.contextFor(
      `${ticket.subject}\n${ticket.description}`,
      provider,
    );
    if (kbContext.isErr()) {
      return kbContext;
    }

    const { concepts, strategy } = kbContext.value;
    let totalUsage: AiUsage = { inputTokens: 0, outputTokens: 0 };
    let correctionHint: string | undefined;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const prompt = buildReplyPrompt({
        tone: input.tone,
        concepts,
        customerFirstName: extractFirstName(ticket.customerName),
        ticket: {
          subject: ticket.subject,
          description: ticket.description,
          category: ticket.category,
          priority: ticket.priority,
          status: ticket.status,
        },
        publicMessages,
        instructions: input.instructions,
        correctionHint,
      });

      const call = await provider.completeText({
        system: prompt.system,
        user: prompt.user,
        maxTokens: 450,
        temperature: 0.5,
        timeoutMs: Math.max(config.ai.timeoutMs, 25_000),
      });

      if (call.isErr()) {
        appLogger.current().business('ai', {
          feature: 'generate_response',
          model: provider.model,
          strategy,
          latency_ms: Date.now() - start,
          outcome: 'error',
        });
        return call;
      }

      totalUsage = addUsage(totalUsage, call.value.usage);
      const checked = validateAndSanitizeDraft(call.value.text);
      if (checked.ok) {
        appLogger.current().business('ai', {
          feature: 'generate_response',
          model: provider.model,
          strategy,
          latency_ms: Date.now() - start,
          attempts: attempt,
          input_tokens: totalUsage.inputTokens,
          output_tokens: totalUsage.outputTokens,
          outcome: 'ok',
        });

        return ok({
          draft: checked.draft,
          model: provider.model,
          usedArticleIds: concepts.map((c) => c.id),
        });
      }

      correctionHint = checked.reason;
    }

    appLogger.current().business('ai', {
      feature: 'generate_response',
      model: provider.model,
      strategy,
      latency_ms: Date.now() - start,
      attempts: 2,
      outcome: 'invalid_output',
    });

    return err(
      AppErrors.externalService(
        provider.name,
        'The AI returned an unusable response. Please try again.',
        { statusCode: 502 },
      ),
    );
  }

  async answerQuestion(
    input: ChatRequest,
  ): Promise<Result<ChatResponseData, AppError>> {
    const start = Date.now();
    const fallbackResponse: ChatResponseData = {
      answered: false,
      answer: CHAT_FALLBACK_ANSWER,
      sources: [],
    };

    // No active articles in bundle -> immediate fallback without touching the AI provider.
    if (this.knowledge.getActiveConcepts().length === 0) {
      appLogger.current().business('ai', {
        feature: 'chat',
        strategy: this.knowledge.getStrategy(),
        latency_ms: Date.now() - start,
        outcome: 'empty_bundle_fallback',
      });
      return ok(fallbackResponse);
    }

    const providerResult = this.resolveProvider();
    if (providerResult.isErr()) {
      return providerResult;
    }
    const provider = providerResult.value;

    let selectionQuery = input.message;
    if (selectionQuery.length < 25) {
      const previousUser = [...input.history]
        .reverse()
        .find((entry) => entry.role === 'user');
      if (previousUser) {
        selectionQuery = `${previousUser.content}\n${selectionQuery}`;
      }
    }

    const kbContext = await this.knowledge.contextFor(selectionQuery, provider);
    if (kbContext.isErr()) {
      return kbContext;
    }

    const { concepts, strategy } = kbContext.value;
    if (concepts.length === 0) {
      appLogger.current().business('ai', {
        feature: 'chat',
        model: provider.model,
        strategy,
        latency_ms: Date.now() - start,
        outcome: 'no_selection_fallback',
      });
      return ok(fallbackResponse);
    }

    const conceptMap = new Map<string, KnowledgeConcept>(
      concepts.map((c) => [c.id, c]),
    );
    let totalUsage: AiUsage = { inputTokens: 0, outputTokens: 0 };
    let correctionHint: string | undefined;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const prompt = buildChatPrompt({
        concepts,
        message: input.message,
        history: input.history,
        correctionHint,
      });

      const call = await provider.completeJson({
        system: prompt.system,
        user: prompt.user,
        schemaName: 'submit_answer',
        jsonSchema: CHAT_JSON_SCHEMA,
        maxTokens: 400,
        temperature: 0.2,
        timeoutMs: config.ai.timeoutMs,
      });

      if (call.isErr()) {
        appLogger.current().business('ai', {
          feature: 'chat',
          model: provider.model,
          strategy,
          latency_ms: Date.now() - start,
          outcome: 'error',
        });
        return call;
      }

      totalUsage = addUsage(totalUsage, call.value.usage);
      const parsed = chatOutputSchema.safeParse(call.value.value);
      if (!parsed.success) {
        correctionHint = parsed.error.issues
          .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
          .join('; ');
        continue;
      }

      const data = parsed.data;
      if (!data.answered) {
        this.logChatSuccess(
          provider.model,
          strategy,
          start,
          attempt,
          totalUsage,
          'unanswerable',
        );
        return ok(fallbackResponse);
      }

      const validConcepts: KnowledgeConcept[] = [];
      const seenIds = new Set<string>();
      for (const id of data.sourceIds) {
        if (seenIds.has(id)) continue;
        const concept = conceptMap.get(id);
        if (concept) {
          seenIds.add(id);
          validConcepts.push(concept);
        }
      }

      const cleanAnswer = stripHtmlTags(data.answer);
      if (cleanAnswer.length === 0 || validConcepts.length === 0) {
        correctionHint =
          'answered=true requires a non-empty answer and at least one valid sourceId from <knowledge>';
        continue;
      }

      // Deterministic grounding check: at least one quoted evidence phrase
      // must appear verbatim (after normalization) in a cited article body.
      const grounded = data.evidence.some((phrase) =>
        validConcepts.some((concept) =>
          quoteAppearsInBody(phrase, concept.body),
        ),
      );

      if (!grounded) {
        correctionHint =
          'your evidence was not found verbatim in the cited articles; quote exact words from the article or reply answered=false';
        continue;
      }

      const sources: ChatSourceDto[] = validConcepts.map((c) => ({
        id: c.id,
        title: c.title,
      }));

      this.logChatSuccess(
        provider.model,
        strategy,
        start,
        attempt,
        totalUsage,
        'answered',
      );

      return ok({
        answered: true,
        answer: cleanAnswer,
        sources,
      });
    }

    // Still ungrounded/invalid after corrective retry -> safe fallback (never hallucinate).
    this.logChatSuccess(
      provider.model,
      strategy,
      start,
      2,
      totalUsage,
      'grounding_fallback',
    );
    return ok(fallbackResponse);
  }

  private logChatSuccess(
    model: string,
    strategy: KnowledgeStrategy,
    startMs: number,
    attempts: number,
    usage: AiUsage,
    outcome: string,
  ): void {
    appLogger.current().business('ai', {
      feature: 'chat',
      model,
      strategy,
      latency_ms: Date.now() - startMs,
      attempts,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      outcome,
    });
  }
}

export const aiService = new AiService();
export default aiService;
