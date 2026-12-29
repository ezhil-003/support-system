import { kbGaps, sql } from '@support-system/db';
import { hashText } from '@/retrieval/chunker.js';
import database from '@/utils/db.js';
import { prepareText } from './hygiene.js';

/** Notes a question the articles couldn't answer. Best effort. */
export async function recordKnowledgeGap(question: string): Promise<void> {
  if (!database.isConnected()) return;
  const text = prepareText(question, 300).replace(/\s+/g, ' ').slice(0, 300);
  await database.query(
    (client) =>
      client
        .insert(kbGaps)
        .values({
          questionHash: hashText(text.toLowerCase().replace(/[?!. ]+$/, '')),
          question: text,
        })
        .onConflictDoUpdate({
          target: kbGaps.questionHash,
          set: {
            timesAsked: sql`${kbGaps.timesAsked} + 1`,
            lastAskedAt: new Date(),
          },
        }),
    'ai.gaps.record',
  );
}
