import type { AiTool } from '../provider.js';

/**
 * Caps the lookups one answer may make, however many the model asks for at
 * once, and keeps the names of those it made.
 */
export function withBudget(
  tools: Record<string, AiTool>,
  maxCalls: number,
  onCall?: (name: string) => void,
): { tools: Record<string, AiTool>; calls: string[] } {
  const calls: string[] = [];
  const limited = Object.entries(tools).map(([name, tool]) => [
    name,
    {
      ...tool,
      async execute(input: unknown) {
        if (calls.length >= maxCalls) {
          return { error: 'No more lookups. Answer with what you have.' };
        }
        calls.push(name);
        onCall?.(name);
        return tool.execute(input);
      },
    } satisfies AiTool,
  ]);
  return { tools: Object.fromEntries(limited), calls };
}
