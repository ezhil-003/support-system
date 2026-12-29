import { aiJobs, type DatabaseTransaction } from '@support-system/db';
import config from '@/config/environment.js';
import appLogger from '@/utils/logger.js';

/**
 * Queues classification in the caller's transaction, so the ticket and its job
 * are saved together. Clearing `claimId` makes a run already in progress on the
 * old text unable to mark the new job as done.
 */
export async function enqueueClassification(
  tx: DatabaseTransaction,
  ticketId: string,
): Promise<void> {
  if (!config.ai.isConfigured) return;
  const job = {
    attempts: 0,
    runAfter: new Date(),
    claimId: null,
    requestId: appLogger.current().requestId() ?? null,
  };
  await tx
    .insert(aiJobs)
    .values({ ticketId, ...job })
    .onConflictDoUpdate({ target: aiJobs.ticketId, set: job });
}
