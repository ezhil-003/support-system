import type { AgentListItemDto } from '@support-system/contracts';
import { asc, eq, users } from '@support-system/db';
import { ok, type AppError, type Result } from '@support-system/result';
import database from '@/utils/db.js';

export const agentService = {
  async list(): Promise<Result<AgentListItemDto[], AppError>> {
    const query = await database.query(
      async (client) =>
        client
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
          })
          .from(users)
          .where(eq(users.role, 'agent'))
          .orderBy(asc(users.name)),
      'agents.list',
    );

    if (query.isErr()) {
      return query;
    }

    return ok(query.value);
  },
};
