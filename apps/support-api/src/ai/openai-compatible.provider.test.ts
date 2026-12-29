import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { OpenAiCompatibleProvider } from './openai-compatible.provider.js';

const SCHEMA = {
  type: 'object',
  properties: { category: { type: 'string' } },
  required: ['category'],
};

function completion(message: Record<string, unknown>): Response {
  return Response.json({
    id: 'x',
    created: 0,
    model: 'test-model',
    choices: [{ index: 0, message, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  });
}

function providerWith(
  respond: (init: RequestInit) => Response | Promise<Response>,
) {
  const requests: Record<string, unknown>[] = [];
  const provider = new OpenAiCompatibleProvider({
    baseUrl: 'https://ai.example.test/v1',
    apiKey: 'test-key',
    model: 'test-model',
    extraBody: { chat_template_kwargs: { enable_thinking: false } },
    fetch: async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return respond(init ?? {});
    },
  });
  return { provider, requests };
}

const jsonRequest = {
  system: 'system prompt',
  user: 'secret ticket text',
  schemaName: 'submit_classification',
  jsonSchema: SCHEMA,
  maxTokens: 100,
  timeoutMs: 2_000,
};

describe('OpenAiCompatibleProvider', () => {
  it('forces the tool call, sends the extra body and returns its arguments', async () => {
    const { provider, requests } = providerWith(() =>
      completion({
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: {
              name: 'submit_classification',
              arguments: '{"category":"billing"}',
            },
          },
        ],
      }),
    );

    const result = await provider.completeJson(jsonRequest);

    expect(result.isOk() && result.value).toEqual({
      value: { category: 'billing' },
      usage: { inputTokens: 10, outputTokens: 5 },
    });
    expect(requests[0]).toMatchObject({
      model: 'test-model',
      tool_choice: {
        type: 'function',
        function: { name: 'submit_classification' },
      },
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it('falls back to JSON in text and ignores inline reasoning', async () => {
    const { provider } = providerWith(() =>
      completion({
        role: 'assistant',
        content: '<think>{"category":"no"}</think>```{"category":"account"}```',
      }),
    );

    const result = await provider.completeJson(jsonRequest);

    expect(result.isOk() && result.value.value).toEqual({
      category: 'account',
    });
  });

  it('returns null for unusable text so the caller can retry', async () => {
    const { provider } = providerWith(() =>
      completion({ role: 'assistant', content: 'no json here' }),
    );

    const result = await provider.completeJson(jsonRequest);

    expect(result.isOk() && result.value.value).toBeNull();
  });

  it('maps 429 to a rate limit error with the retry delay', async () => {
    const { provider } = providerWith(() =>
      Response.json(
        { error: { message: 'slow down' } },
        { status: 429, headers: { 'retry-after': '0' } },
      ),
    );

    const result = await provider.completeText(jsonRequest);

    expect(result.isErr() && result.error._tag).toBe('RateLimitedError');
  });

  it('does not retry auth failures and keeps the prompt out of the error', async () => {
    const { provider, requests } = providerWith(() =>
      Response.json({ error: { message: 'bad key' } }, { status: 401 }),
    );

    const result = await provider.completeText(jsonRequest);

    expect(requests).toHaveLength(1);
    expect(result.isErr() && result.error.httpStatus).toBe(502);
    const cause =
      result.isErr() && 'cause' in result.error ? result.error.cause : null;
    expect(cause).toBeInstanceOf(Error);
    expect(Object.values(cause as Error)).toEqual([]);
    expect((cause as Error).message).not.toContain('secret ticket text');
  });

  it('reports a timeout when the host does not answer in time', async () => {
    const { provider } = providerWith(
      (init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(init.signal?.reason),
          );
        }),
    );

    const result = await provider.completeText({
      ...jsonRequest,
      timeoutMs: 20,
    });

    expect(result.isErr() && result.error.message).toContain('too long');
  });

  it('runs lookups between rounds and forces the answer when they run out', async () => {
    const callTool = (name: string, args: string) =>
      completion({
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'c1', type: 'function', function: { name, arguments: args } },
        ],
      });
    let round = 0;
    const { provider, requests } = providerWith(() => {
      round += 1;
      return round <= 2
        ? callTool('find', '{"q":"x"}')
        : callTool('submit_classification', '{"category":"billing"}');
    });
    const seen: unknown[] = [];

    const result = await provider.completeJson({
      ...jsonRequest,
      maxToolSteps: 2,
      tools: {
        find: {
          description: 'Find things',
          inputSchema: z.strictObject({ q: z.string() }),
          execute: (input) => {
            seen.push(input);
            return Promise.resolve({ found: 'needle' });
          },
        },
      },
    });

    expect(result.isOk() && result.value.value).toEqual({
      category: 'billing',
    });
    expect(seen).toEqual([{ q: 'x' }, { q: 'x' }]);
    expect(requests.map((r) => r.tool_choice)).toEqual([
      'required',
      'required',
      { type: 'function', function: { name: 'submit_classification' } },
    ]);
    expect(JSON.stringify(requests[1])).toContain('needle');
    // Tokens of every round are counted, not only the last one.
    expect(result.isOk() && result.value.usage.inputTokens).toBe(30);
  });
});
