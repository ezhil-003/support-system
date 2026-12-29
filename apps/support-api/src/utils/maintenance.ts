import { idempotencyKeys, lte, sessions } from '@support-system/db';
import { aiJobRunner } from '@/ai/jobs.js';
import knowledgeService from '@/knowledge/knowledge.service.js';
import {
  embedPending,
  syncArticleIndex,
  syncResolvedTickets,
} from '@/retrieval/indexer.js';
import database from '@/utils/db.js';
import appLogger from '@/utils/logger.js';

const JOB_SWEEP_MS = 30_000;
const PURGE_MS = 60 * 60_000;
const INDEX_SWEEP_MS = 60_000;
/** Kept for a while after they expire, for "where was I signed in" questions. */
const SESSION_RETENTION_MS = 7 * 24 * 60 * 60_000;

/** Removes rows that no longer have any effect. */
export async function purgeExpired(now = new Date()): Promise<void> {
  const event = appLogger.wide('maintenance.purge');
  await appLogger.runWithEvent(event, async () => {
    const purged = await database.query(async (client) => {
      const keys = await client
        .delete(idempotencyKeys)
        .where(lte(idempotencyKeys.expiresAt, now));
      const oldSessions = await client
        .delete(sessions)
        .where(
          lte(
            sessions.expiresAt,
            new Date(now.getTime() - SESSION_RETENTION_MS),
          ),
        );
      return {
        idempotency_keys: keys.rowCount ?? 0,
        sessions: oldSessions.rowCount ?? 0,
      };
    }, 'maintenance.purge');

    if (purged.isErr()) event.error(purged.error).emit();
    else event.business('purged', purged.value).outcome('success').emit();
  });
}

/**
 * Keeps the search index in step with the articles and resolved tickets, and
 * embeds what has no vector yet. A failure just leaves keyword search.
 */
export async function refreshSearchIndex(): Promise<void> {
  const event = appLogger.wide('retrieval.index');
  await appLogger.runWithEvent(event, async () => {
    const articles = await syncArticleIndex([
      ...knowledgeService.getActiveConcepts(),
    ]);
    if (articles.isErr()) event.error(articles.error);
    const resolved = await syncResolvedTickets();
    if (resolved.isErr()) event.error(resolved.error);
    const embedded = await embedPending();

    const changed =
      (articles.isOk() &&
        articles.value.written + articles.value.removed > 0) ||
      (resolved.isOk() && resolved.value > 0) ||
      (embedded.isOk() && embedded.value > 0);
    // Silent when there was nothing to do, which is almost always.
    if (!changed && articles.isOk() && resolved.isOk()) return;
    event
      .business('retrieval', {
        articles: articles.isOk() ? articles.value : undefined,
        tickets: resolved.isOk() ? resolved.value : undefined,
        embedded: embedded.isOk() ? embedded.value : 0,
      })
      .emit();
  });
}

/** Starts the periodic work of a long-running server. Returns the stop function. */
export function startMaintenance(): () => void {
  aiJobRunner.wake();
  void purgeExpired();
  void refreshSearchIndex();
  // unref: these timers must never keep the process alive.
  const timers = [
    setInterval(() => aiJobRunner.wake(), JOB_SWEEP_MS).unref(),
    setInterval(() => void purgeExpired(), PURGE_MS).unref(),
    setInterval(() => void refreshSearchIndex(), INDEX_SWEEP_MS).unref(),
  ];
  return () => {
    for (const timer of timers) clearInterval(timer);
  };
}
