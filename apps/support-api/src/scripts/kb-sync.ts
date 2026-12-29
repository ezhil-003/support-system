import { db, knowledgeBase, notInArray } from '@support-system/db';
import config from '@/config/environment.js';
import { loadBundle } from '@/knowledge/bundle.js';
import { resolveKnowledgeDir } from '@/knowledge/knowledge.service.js';

async function syncKnowledgeBase(): Promise<void> {
  if (!config.databaseUrl) {
    throw new Error(
      'DB_URL must be configured in root .env before running kb:sync',
    );
  }

  const dir = resolveKnowledgeDir();
  const loaded = loadBundle(dir, {
    budgetTokens: config.kb.contextBudgetTokens,
  });

  if (loaded.isErr()) {
    throw new Error(`Failed to load OKF bundle: ${loaded.error.message}`);
  }

  const errors = loaded.value.issues.filter((i) => i.level === 'error');
  if (errors.length > 0) {
    throw new Error(
      `Refusing to sync bundle with ${errors.length} lint error(s). Run pnpm kb:lint first.`,
    );
  }

  const active = loaded.value.activeConcepts;
  const database = db().connect(config.databaseUrl);

  try {
    const txResult = await database.tx(async (tx) => {
      const now = new Date();
      for (const concept of active) {
        await tx
          .insert(knowledgeBase)
          .values({
            slug: concept.id,
            title: concept.title,
            content: concept.body,
            category: concept.category,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: knowledgeBase.slug,
            set: {
              title: concept.title,
              content: concept.body,
              category: concept.category,
              updatedAt: now,
            },
          });
      }

      if (active.length === 0) {
        await tx.delete(knowledgeBase);
      } else {
        const activeSlugs = active.map((c) => c.id);
        await tx
          .delete(knowledgeBase)
          .where(notInArray(knowledgeBase.slug, activeSlugs));
      }

      return active.length;
    }, 'kb.sync');

    if (txResult.isErr()) {
      throw txResult.error;
    }

    process.stdout.write(
      `KB sync complete: upserted ${txResult.value} active concept(s) into knowledge_base.\n`,
    );
  } finally {
    await database.close();
  }
}

syncKnowledgeBase().catch((cause: unknown) => {
  process.stderr.write(
    `KB sync failed: ${cause instanceof Error ? cause.message : String(cause)}\n`,
  );
  process.exit(1);
});
