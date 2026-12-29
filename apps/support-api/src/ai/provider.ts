import type { AppError, Result } from '@support-system/result';
import type { z } from 'zod';

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

/** A lookup the model may call before it answers. Read-only by convention. */
export interface AiTool {
  description: string;
  inputSchema: z.ZodType;
  execute: (input: unknown) => Promise<unknown>;
}

export interface CompleteJsonRequest {
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  tools?: Record<string, AiTool>;
  /** Lookup rounds allowed before the answer is forced. */
  maxToolSteps?: number;
  maxTokens: number;
  temperature?: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface CompleteTextRequest {
  system: string;
  user: string;
  maxTokens: number;
  temperature?: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;

  completeJson(
    req: CompleteJsonRequest,
  ): Promise<Result<{ value: unknown; usage: AiUsage }, AppError>>;

  completeText(
    req: CompleteTextRequest,
  ): Promise<Result<{ text: string; usage: AiUsage }, AppError>>;
}

export function extractFirstBalancedJsonObject(rawText: string): unknown {
  const withoutFences = rawText
    .replace(/```(?:json)?\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  const start = withoutFences.indexOf('{');
  if (start === -1) {
    throw new SyntaxError('No JSON object found in model response');
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < withoutFences.length; i += 1) {
    const ch = withoutFences[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const slice = withoutFences.slice(start, i + 1);
        return JSON.parse(slice) as unknown;
      }
    }
  }

  throw new SyntaxError('Unterminated JSON object in model response');
}
