import { randomUUID } from 'node:crypto';
import { aiJobs, and, asc, eq, lte, type AiJobRow } from '@support-system/db';
import aiServiceSingleton, { type AiService } from '@/ai/ai.service.js';
import database from '@/utils/db.js';
import appLogger from '@/utils/logger.js';

const MAX_ATTEMPTS = 3;
/** A crashed worker's job becomes available again after this long. */
const LEASE_MS = 2 * 60_000;
const FIRST_RETRY_MS = 30_000;

export class AiJobRunner {
  private running: Promise<void> | undefined;
  private wokenWhileRunning = false;

  constructor(private readonly service: AiService = aiServiceSingleton) {}

  /** Starts working through due jobs, unless already doing so. Never throws. */
  wake(): void {
    if (this.running) {
      this.wokenWhileRunning = true;
      return;
    }
    this.running = this.drain().finally(() => {
      this.running = undefined;
      if (this.wokenWhileRunning) {
        this.wokenWhileRunning = false;
        this.wake();
      }
    });
  }

  /** Runs every due job, then resolves. Safe to run in several processes. */
  async drain(): Promise<void> {
    while (database.isConnected()) {
      const job = await this.claimNext();
      if (!job) return;
      await this.run(job);
    }
  }

  private async claimNext(): Promise<AiJobRow | undefined> {
    const now = new Date();
    const claimed = await database.tx(async (tx) => {
      // SKIP LOCKED: two workers never wait for, or get, the same job.
      const [next] = await tx
        .select()
        .from(aiJobs)
        .where(lte(aiJobs.runAfter, now))
        .orderBy(asc(aiJobs.runAfter))
        .limit(1)
        .for('update', { skipLocked: true });
      if (!next) return undefined;

      const [job] = await tx
        .update(aiJobs)
        .set({
          attempts: next.attempts + 1,
          claimId: randomUUID(),
          runAfter: new Date(now.getTime() + LEASE_MS),
        })
        .where(eq(aiJobs.ticketId, next.ticketId))
        .returning();
      return job;
    }, 'ai_jobs.claim');

    if (claimed.isErr()) {
      appLogger.wide('ai.job.claim_failed').error(claimed.error).emit('error');
      return undefined;
    }
    return claimed.value;
  }

  private async run(job: AiJobRow): Promise<void> {
    const event = appLogger
      .wide('ai.job')
      // The request that queued it: one id finds the request and its job.
      .request({ id: job.requestId ?? undefined })
      .business('ai', {
        feature: 'classify',
        ticket_id: job.ticketId,
        attempt: job.attempts,
        queued_ms: Date.now() - job.createdAt.getTime(),
      });

    await appLogger.runWithEvent(event, async () => {
      const mine = and(
        eq(aiJobs.ticketId, job.ticketId),
        eq(aiJobs.claimId, job.claimId ?? ''),
      );
      const result = await this.service.analyseStoredTicket(job.ticketId);
      const retry = result.isErr() && job.attempts < MAX_ATTEMPTS;

      const settled = await database.query(
        async (client) =>
          retry
            ? client
                .update(aiJobs)
                .set({
                  runAfter: new Date(
                    Date.now() + FIRST_RETRY_MS * 4 ** (job.attempts - 1),
                  ),
                })
                .where(mine)
            : client.delete(aiJobs).where(mine),
        retry ? 'ai_jobs.retry_later' : 'ai_jobs.finish',
      );

      if (result.isErr()) event.error(result.error);
      if (settled.isErr()) event.error(settled.error);
      event
        .business('ai', {
          result: retry ? 'retry' : result.isErr() ? 'gave_up' : 'done',
        })
        .emit();
    });
  }
}

export const aiJobRunner = new AiJobRunner();
