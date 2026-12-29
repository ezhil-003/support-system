import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import {
  APICallError,
  generateText,
  isStepCount,
  jsonSchema,
  RetryError,
  tool,
  ToolChoiceViolationError,
  type LanguageModel,
  type LanguageModelUsage,
} from 'ai';
import {
  extractFirstBalancedJsonObject,
  type AiProvider,
  type AiUsage,
  type CompleteJsonRequest,
  type CompleteTextRequest,
} from './provider.js';

const MAX_RETRIES = 2;

export interface OpenAiCompatibleProviderOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Host-specific request fields, e.g. the switch that turns reasoning off. */
  extraBody?: Record<string, unknown>;
  fetch?: typeof fetch;
}

function toUsage(usage: LanguageModelUsage): AiUsage {
  return {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
  };
}

// Some hosts return reasoning inline instead of in a separate field.
function stripReasoning(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

// Null on parse failure lets AiService's corrective retry recover.
function parseJsonReply(text: string): unknown {
  try {
    return extractFirstBalancedJsonObject(stripReasoning(text));
  } catch {
    return null;
  }
}

function mapError(cause: unknown, timedOut: boolean): AppError {
  const last = RetryError.isInstance(cause) ? cause.lastError : cause;
  const apiError = APICallError.isInstance(last) ? last : undefined;
  const status = apiError?.statusCode;

  if (status === 429) {
    const retryAfter = Number(apiError?.responseHeaders?.['retry-after']);
    return AppErrors.rateLimited(
      'AI service is currently rate limited. Please try again shortly.',
      {
        retryAfterSeconds:
          Number.isInteger(retryAfter) && retryAfter > 0 ? retryAfter : 15,
      },
    );
  }

  // The SDK error carries the request body (ticket text), so it is never
  // attached as the cause: causes end up in the logs.
  const safeCause = new Error(
    timedOut
      ? 'AI request timed out'
      : `AI request failed (status ${status ?? 'unknown'})`,
  );

  return AppErrors.externalService(
    'ai',
    timedOut
      ? 'The AI service took too long to respond. Please try again.'
      : 'The AI service is temporarily unavailable. Please try again.',
    { statusCode: timedOut ? 504 : (status ?? 502), cause: safeCause },
  );
}

export class OpenAiCompatibleProvider implements AiProvider {
  readonly name = 'openai-compatible';
  readonly model: string;
  private readonly languageModel: LanguageModel;

  constructor(options: OpenAiCompatibleProviderOptions) {
    this.model = options.model;
    const provider = createOpenAICompatible({
      name: 'ai',
      baseURL: options.baseUrl,
      apiKey: options.apiKey,
      fetch: options.fetch,
      transformRequestBody: (body) => ({ ...body, ...options.extraBody }),
    });
    this.languageModel = provider.chatModel(options.model);
  }

  // One deadline covers all attempts, so retries never extend a request.
  private async run<T>(
    req: { timeoutMs: number; signal?: AbortSignal },
    exec: (abortSignal: AbortSignal) => Promise<T>,
  ): Promise<Result<T, AppError>> {
    const timeout = AbortSignal.timeout(req.timeoutMs);
    const signal = req.signal
      ? AbortSignal.any([req.signal, timeout])
      : timeout;

    try {
      return ok(await exec(signal));
    } catch (cause) {
      return err(mapError(cause, timeout.aborted));
    }
  }

  async completeJson(
    req: CompleteJsonRequest,
  ): Promise<Result<{ value: unknown; usage: AiUsage }, AppError>> {
    const lookups = Object.entries(req.tools ?? {});
    const lookupSteps = lookups.length > 0 ? (req.maxToolSteps ?? 3) : 0;
    const submit = { type: 'tool' as const, toolName: req.schemaName };

    return this.run(req, async (abortSignal) => {
      const request = generateText({
        model: this.languageModel,
        instructions: req.system,
        prompt: req.user,
        maxOutputTokens: req.maxTokens,
        temperature: req.temperature ?? 0.2,
        maxRetries: MAX_RETRIES,
        abortSignal,
        tools: {
          ...Object.fromEntries(
            lookups.map(([name, lookup]) => [
              name,
              tool({
                description: lookup.description,
                inputSchema: lookup.inputSchema,
                execute: (input) => lookup.execute(input),
              }),
            ]),
          ),
          // No `execute`: calling it ends the loop with its input as the answer.
          [req.schemaName]: tool({
            description: `Submit the structured output for ${req.schemaName}`,
            inputSchema: jsonSchema(req.jsonSchema),
          }),
        },
        toolChoice: lookupSteps > 0 ? 'required' : submit,
        stopWhen: isStepCount(lookupSteps + 1),
        prepareStep: ({ stepNumber }) =>
          stepNumber >= lookupSteps ? { toolChoice: submit } : undefined,
      });

      try {
        const { toolCalls, text, usage } = await request;
        const call = toolCalls.find(
          (c) => c.toolName === req.schemaName && !c.invalid,
        );
        return {
          value: call ? call.input : parseJsonReply(text),
          usage: toUsage(usage),
        };
      } catch (error) {
        // The SDK throws when a model answers in text despite the forced tool;
        // smaller models do that, so read the JSON from the reply instead.
        if (!ToolChoiceViolationError.isInstance(error)) {
          throw error;
        }
        const text = error.content
          .map((part) => (part.type === 'text' ? part.text : ''))
          .join('');
        return {
          value: parseJsonReply(text),
          usage: { inputTokens: 0, outputTokens: 0 },
        };
      }
    });
  }

  async completeText(
    req: CompleteTextRequest,
  ): Promise<Result<{ text: string; usage: AiUsage }, AppError>> {
    const response = await this.run(req, (abortSignal) =>
      generateText({
        model: this.languageModel,
        instructions: req.system,
        prompt: req.user,
        maxOutputTokens: req.maxTokens,
        temperature: req.temperature ?? 0.5,
        maxRetries: MAX_RETRIES,
        abortSignal,
      }),
    );

    if (response.isErr()) {
      return response;
    }

    return ok({
      text: stripReasoning(response.value.text),
      usage: toUsage(response.value.usage),
    });
  }
}
