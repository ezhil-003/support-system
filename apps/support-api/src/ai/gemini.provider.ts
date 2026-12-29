import {
  FunctionCallingConfigMode,
  GoogleGenAI,
  type GenerateContentResponse,
} from '@google/genai';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import {
  extractFirstBalancedJsonObject,
  type AiProvider,
  type AiUsage,
  type CompleteJsonRequest,
  type CompleteTextRequest,
} from './provider.js';

const MAX_RETRIES = 2;
const MAX_TOTAL_BACKOFF_MS = 8_000;
const BASE_BACKOFF_MS = 400;

export interface GeminiProviderOptions {
  apiKey: string;
  model: string;
  sleep?: (ms: number) => Promise<void>;
}

interface NormalizedProviderFailure {
  statusCode?: number;
  retryAfterSeconds?: number;
  retryable: boolean;
  isTimeout: boolean;
  isRateLimit: boolean;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractUsage(response: GenerateContentResponse): AiUsage {
  return {
    inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
  };
}

function extractNonThoughtText(response: GenerateContentResponse): string {
  const parts = response.candidates?.[0]?.content?.parts;
  if (!parts || parts.length === 0) {
    return response.text ?? '';
  }

  const textChunks: string[] = [];
  for (const part of parts) {
    if ('thought' in part && part.thought === true) {
      continue;
    }
    if (typeof part.text === 'string') {
      textChunks.push(part.text);
    }
  }
  return textChunks.join('');
}

function extractFunctionCallArgs(
  response: GenerateContentResponse,
  schemaName: string,
): unknown | undefined {
  const calls = response.functionCalls;
  if (calls && calls.length > 0) {
    const matched = calls.find((c) => c.name === schemaName) ?? calls[0];
    if (matched && matched.args !== undefined) {
      return matched.args;
    }
  }

  const parts = response.candidates?.[0]?.content?.parts;
  if (parts) {
    for (const part of parts) {
      if ('thought' in part && part.thought === true) {
        continue;
      }
      if (part.functionCall && part.functionCall.args !== undefined) {
        return part.functionCall.args;
      }
    }
  }

  return undefined;
}

function classifyProviderError(
  cause: unknown,
  timedOut: boolean,
): NormalizedProviderFailure {
  if (timedOut) {
    return {
      statusCode: 504,
      retryable: false,
      isTimeout: true,
      isRateLimit: false,
    };
  }

  let statusCode: number | undefined;
  let retryAfterSeconds: number | undefined;
  let statusText = '';

  if (typeof cause === 'object' && cause !== null) {
    const obj = cause as Record<string, unknown>;
    if (typeof obj.status === 'number') {
      statusCode = obj.status;
    } else if (typeof obj.statusCode === 'number') {
      statusCode = obj.statusCode;
    }
    if (typeof obj.status === 'string') {
      statusText = obj.status.toUpperCase();
    } else if (typeof obj.message === 'string') {
      statusText = obj.message.toUpperCase();
    }

    const retryHeader =
      typeof obj.headers === 'object' &&
      obj.headers !== null &&
      'retry-after' in obj.headers
        ? (obj.headers as Record<string, unknown>)['retry-after']
        : undefined;
    if (typeof retryHeader === 'string' && /^\d+$/.test(retryHeader.trim())) {
      retryAfterSeconds = Number.parseInt(retryHeader.trim(), 10);
    }
  }

  const isRateLimit =
    statusCode === 429 || statusText.includes('RESOURCE_EXHAUSTED');
  const isClientConfigError =
    statusCode !== undefined &&
    [400, 401, 403, 404].includes(statusCode) &&
    !isRateLimit;
  const isServerOrNetwork =
    !isClientConfigError &&
    (statusCode === undefined ||
      statusCode >= 500 ||
      statusText.includes('UNAVAILABLE') ||
      statusText.includes('DEADLINE_EXCEEDED'));

  return {
    statusCode,
    retryAfterSeconds,
    retryable: isRateLimit || isServerOrNetwork,
    isTimeout: statusText.includes('DEADLINE_EXCEEDED'),
    isRateLimit,
  };
}

function mapFailureToAppError(
  failure: NormalizedProviderFailure,
  cause: unknown,
): AppError {
  if (failure.isRateLimit) {
    return AppErrors.rateLimited(
      'AI service is currently rate limited. Please try again shortly.',
      { retryAfterSeconds: failure.retryAfterSeconds ?? 15 },
    );
  }
  if (failure.isTimeout) {
    return AppErrors.externalService(
      'gemini',
      'The AI service took too long to respond. Please try again.',
      { statusCode: 504, cause },
    );
  }
  return AppErrors.externalService(
    'gemini',
    'The AI service is temporarily unavailable. Please try again.',
    { statusCode: failure.statusCode ?? 502, cause },
  );
}

export class GeminiProvider implements AiProvider {
  readonly name = 'gemini';
  readonly model: string;
  private readonly client: GoogleGenAI;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: GeminiProviderOptions) {
    this.model = options.model;
    this.client = new GoogleGenAI({ apiKey: options.apiKey });
    this.sleep = options.sleep ?? defaultSleep;
  }

  private async runWithRetry<T>(
    timeoutMs: number,
    externalSignal: AbortSignal | undefined,
    exec: (signal: AbortSignal) => Promise<T>,
  ): Promise<Result<T, AppError>> {
    let totalBackoffMs = 0;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      const controller = new AbortController();
      let timedOut = false;

      const onExternalAbort = () => controller.abort();
      if (externalSignal) {
        if (externalSignal.aborted) {
          controller.abort();
        } else {
          externalSignal.addEventListener('abort', onExternalAbort, {
            once: true,
          });
        }
      }

      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      try {
        const result = await exec(controller.signal);
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onExternalAbort);
        return ok(result);
      } catch (cause) {
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onExternalAbort);

        const failure = classifyProviderError(cause, timedOut);
        const canRetry =
          failure.retryable &&
          attempt < MAX_RETRIES &&
          totalBackoffMs < MAX_TOTAL_BACKOFF_MS &&
          !externalSignal?.aborted;

        if (!canRetry) {
          return err(mapFailureToAppError(failure, cause));
        }

        const jitter = Math.floor(Math.random() * 200);
        const exponentialMs = BASE_BACKOFF_MS * 2 ** attempt + jitter;
        const requestedMs = failure.retryAfterSeconds
          ? failure.retryAfterSeconds * 1_000
          : exponentialMs;
        const delayMs = Math.min(
          requestedMs,
          MAX_TOTAL_BACKOFF_MS - totalBackoffMs,
        );

        if (delayMs > 0) {
          totalBackoffMs += delayMs;
          await this.sleep(delayMs);
        }
      }
    }

    return err(
      AppErrors.externalService(
        'gemini',
        'The AI service is temporarily unavailable. Please try again.',
      ),
    );
  }

  async completeJson(
    req: CompleteJsonRequest,
  ): Promise<Result<{ value: unknown; usage: AiUsage }, AppError>> {
    const responseResult = await this.runWithRetry(
      req.timeoutMs,
      req.signal,
      async (signal) =>
        this.client.models.generateContent({
          model: this.model,
          contents: req.user,
          config: {
            systemInstruction: req.system,
            maxOutputTokens: req.maxTokens,
            temperature: req.temperature ?? 0.2,
            abortSignal: signal,
            httpOptions: {
              timeout: req.timeoutMs,
            },
            tools: [
              {
                functionDeclarations: [
                  {
                    name: req.schemaName,
                    description: `Submit the structured output for ${req.schemaName}`,
                    parametersJsonSchema: req.jsonSchema,
                  },
                ],
              },
            ],
            toolConfig: {
              functionCallingConfig: {
                mode: FunctionCallingConfigMode.ANY,
                allowedFunctionNames: [req.schemaName],
              },
            },
          },
        }),
    );

    if (responseResult.isErr()) {
      return responseResult;
    }

    const response = responseResult.value;
    const usage = extractUsage(response);

    const fnArgs = extractFunctionCallArgs(response, req.schemaName);
    if (fnArgs !== undefined) {
      return ok({ value: fnArgs, usage });
    }

    // Fallback path: model answered in text instead of function calling.
    // Return null on parse failure so AiService's corrective retry loop can recover.
    const text = extractNonThoughtText(response);
    try {
      const parsed = extractFirstBalancedJsonObject(text);
      return ok({ value: parsed, usage });
    } catch {
      return ok({ value: null, usage });
    }
  }

  async completeText(
    req: CompleteTextRequest,
  ): Promise<Result<{ text: string; usage: AiUsage }, AppError>> {
    const responseResult = await this.runWithRetry(
      req.timeoutMs,
      req.signal,
      async (signal) =>
        this.client.models.generateContent({
          model: this.model,
          contents: req.user,
          config: {
            systemInstruction: req.system,
            maxOutputTokens: req.maxTokens,
            temperature: req.temperature ?? 0.5,
            abortSignal: signal,
            httpOptions: {
              timeout: req.timeoutMs,
            },
          },
        }),
    );

    if (responseResult.isErr()) {
      return responseResult;
    }

    const response = responseResult.value;
    return ok({
      text: extractNonThoughtText(response),
      usage: extractUsage(response),
    });
  }
}
