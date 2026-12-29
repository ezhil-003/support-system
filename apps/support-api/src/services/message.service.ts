import type {
  CreateMessageRequest,
  CreateMessageResponseData,
} from '@support-system/contracts';
import { and, eq, messages, tickets } from '@support-system/db';
import {
  AppErrors,
  err,
  type AppError,
  type Result,
} from '@support-system/result';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import database from '@/utils/db.js';
import {
  runOnce,
  type IdempotencyRequest,
  type Replayable,
} from '@/utils/idempotency.js';

export const messageService = {
  async create(
    actor: AuthenticatedUser,
    ticketId: string,
    input: CreateMessageRequest,
    idempotency?: IdempotencyRequest,
  ): Promise<Result<Replayable<CreateMessageResponseData>, AppError>> {
    if (actor.role === 'customer' && (input.isInternal || input.aiAssisted)) {
      return err(
        AppErrors.forbidden(
          'Customers cannot create internal notes or AI-assisted agent replies',
          { resource: 'message', action: 'create_internal' },
        ),
      );
    }

    const isInternal = actor.role === 'agent' ? input.isInternal : false;
    const aiAssisted = actor.role === 'agent' ? input.aiAssisted : false;
    const visibility =
      actor.role === 'agent' ? undefined : eq(tickets.customerId, actor.id);

    // The row lock serialises replies to one ticket, so first response,
    // auto-assignment and reopening are each decided once.
    return database.tx(async (tx) => {
      const [ticket] = await tx
        .select({
          id: tickets.id,
          status: tickets.status,
          assignedAgentId: tickets.assignedAgentId,
          firstResponseAt: tickets.firstResponseAt,
          version: tickets.version,
        })
        .from(tickets)
        .where(and(eq(tickets.id, ticketId), visibility))
        .for('update')
        .limit(1);

      if (!ticket) {
        throw AppErrors.notFound('Ticket', ticketId);
      }

      return runOnce(tx, idempotency, async () => {
        const [created] = await tx
          .insert(messages)
          .values({
            ticketId: ticket.id,
            senderId: actor.id,
            message: input.message,
            isInternal,
            aiAssisted,
          })
          .returning();
        if (!created) {
          throw AppErrors.internal('Failed to create message');
        }

        // Internal notes leave the ticket untouched: a customer would otherwise
        // see `updatedAt` move and know that agents are discussing it.
        if (!isInternal) {
          const now = new Date();
          const reopens =
            actor.role === 'customer' && ticket.status === 'resolved';
          const opens = actor.role === 'agent' && ticket.status === 'new';
          const claims =
            actor.role === 'agent' && ticket.assignedAgentId === null;

          await tx
            .update(tickets)
            .set({
              updatedAt: now,
              ...(reopens || opens ? { status: 'open' as const } : {}),
              ...(reopens ? { resolvedAt: null } : {}),
              ...(claims ? { assignedAgentId: actor.id } : {}),
              ...(actor.role === 'agent' && ticket.firstResponseAt === null
                ? { firstResponseAt: now }
                : {}),
              // Plain replies don't make an agent's open form stale.
              ...(reopens || opens || claims
                ? { version: ticket.version + 1 }
                : {}),
            })
            .where(eq(tickets.id, ticket.id));
        }

        return {
          message: {
            id: created.id,
            message: created.message,
            ...(actor.role === 'agent' ? { isInternal, aiAssisted } : {}),
            sender: { id: actor.id, name: actor.name, role: actor.role },
            createdAt: created.createdAt.toISOString(),
          },
        };
      });
    }, 'messages.create');
  },
};
