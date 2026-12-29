import config from '@/config/environment.js';
import knowledgeService from '@/knowledge/knowledge.service.js';
import {
  embedPending,
  syncArticleIndex,
  syncResolvedTickets,
} from '@/retrieval/indexer.js';
import database, { initDatabase } from '@/utils/db.js';

/** Builds the search index now instead of waiting for the server to. */
async function indexKnowledge(): Promise<void> {
  if (!config.databaseUrl) {
    throw new Error('DB_URL must be configured in root .env');
  }
  const connected = await initDatabase(config.databaseUrl);
  if (connected.isErr()) throw connected.error;

  try {
    if (!knowledgeService.load())
      throw new Error('Knowledge bundle not loaded');
    const articles = await syncArticleIndex([
      ...knowledgeService.getActiveConcepts(),
    ]);
    if (articles.isErr()) throw articles.error;
    const tickets = await syncResolvedTickets();
    if (tickets.isErr()) throw tickets.error;
    const embedded = await embedPending();

    process.stdout.write(
      `Indexed articles (${articles.value.written} written, ${articles.value.removed} removed) and ${tickets.value} resolved ticket(s).\n`,
    );
    process.stdout.write(
      embedded.isOk()
        ? `Embedded ${embedded.value} chunk(s) with ${config.embedding.model}.\n`
        : 'Embeddings are unavailable right now: keyword search works, and the server retries every minute.\n',
    );
  } finally {
    await database.close();
  }
}

indexKnowledge().catch((cause: unknown) => {
  process.stderr.write(
    `KB index failed: ${cause instanceof Error ? cause.message : String(cause)}\n`,
  );
  process.exit(1);
});
