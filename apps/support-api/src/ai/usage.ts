import { aiUsage, and, eq, gte, sql } from '@support-system/db';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import config from '@/config/environment.js';
import database from '@/utils/db.js';
import appLogger from '@/utils/logger.js';
import type { AiUsage } from './provider.js';

export interface UsageEntry {
  feature: string;
  model: string;
  userId?: string;
  usage: AiUsage;
  latencyMs: number;
  outcome: string;
  cached?: boolean;
}

/** Best effort: losing a usage row must never fail the answer it describes. */
export async function recordUsage(entry: UsageEntry): Promise<void> {
  if (!database.isConnected()) return;
  const saved = await database.query(
    (client) =>
      client.insert(aiUsage).values({
        feature: entry.feature,
        model: entry.model.slice(0, 100),
        userId: entry.userId,
        inputTokens: entry.usage.inputTokens,
        outputTokens: entry.usage.outputTokens,
        latencyMs: Math.round(entry.latencyMs),
        outcome: entry.outcome,
        cached: entry.cached ?? false,
      }),
    'ai.usage.record',
  );
  if (saved.isErr()) {
    appLogger.current().set('ai_usage_not_recorded', true);
  }
}

export function startOfUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

/** Rate limiting counts requests; this caps what those requests may cost. */
export async function checkDailyBudget(
  userId: string,
  budget = config.ai.dailyTokenBudget,
  now = new Date(),
): Promise<Result<void, AppError>> {
  if (budget === 0 || !database.isConnected()) return ok(undefined);

  const spent = await database.query(async (client) => {
    const [row] = await client
      .select({
        tokens: sql<number>`coalesce(sum(${aiUsage.inputTokens} + ${aiUsage.outputTokens}), 0)::int`,
      })
      .from(aiUsage)
      .where(
        and(
          eq(aiUsage.userId, userId),
          gte(aiUsage.createdAt, startOfUtcDay(now)),
        ),
      );
    return row?.tokens ?? 0;
  }, 'ai.usage.budget');
  if (spent.isErr()) return spent;

  if (spent.value >= budget) {
    const tomorrow = startOfUtcDay(now).getTime() + 24 * 60 * 60_000;
    return err(
      AppErrors.rateLimited(
        'You have reached the daily AI limit. It resets at midnight UTC.',
        {
          retryAfterSeconds: Math.ceil((tomorrow - now.getTime()) / 1000),
        },
      ),
    );
  }
  return ok(undefined);
}
