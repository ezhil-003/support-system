import type {
  CreateMessageRequest,
  CreateMessageResponseData,
  MessageDto,
} from '@support-system/contracts';
import { and, eq, messages, tickets } from '@support-system/db';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import database from '@/utils/db.js';

export const messageService = {
  async create(
    actor: AuthenticatedUser,
    ticketId: string,
    input: CreateMessageRequest,
  ): Promise<Result<CreateMessageResponseData, AppError>> {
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

    // ACID transaction with row-level lock on ticket to prevent race conditions
    // on firstResponseAt, auto-assignment, and resolved->open reopen transitions.
    const txResult = await database.tx(async (tx) => {
      const [ticket] = await tx
        .select({
          id: tickets.id,
          status: tickets.status,
          assignedAgentId: tickets.assignedAgentId,
          firstResponseAt: tickets.firstResponseAt,
          resolvedAt: tickets.resolvedAt,
        })
        .from(tickets)
        .where(and(eq(tickets.id, ticketId), visibility))
        .for('update')
        .limit(1);

      if (!ticket) {
        return null;
      }

      const now = new Date();
      const [created] = await tx
        .insert(messages)
        .values({
          ticketId: ticket.id,
          senderId: actor.id,
          message: input.message,
          isInternal,
          aiAssisted,
        })
        .returning({
          id: messages.id,
          message: messages.message,
          isInternal: messages.isInternal,
          aiAssisted: messages.aiAssisted,
          createdAt: messages.createdAt,
        });

      const ticketUpdates: {
        updatedAt: Date;
        status?: 'open';
        assignedAgentId?: string;
        firstResponseAt?: Date;
        resolvedAt?: null;
      } = {
        updatedAt: now,
      };

      if (actor.role === 'customer') {
        if (ticket.status === 'resolved') {
          ticketUpdates.status = 'open';
          ticketUpdates.resolvedAt = null;
        }
      } else if (!isInternal) {
        if (ticket.firstResponseAt === null) {
          ticketUpdates.firstResponseAt = now;
        }
        if (ticket.assignedAgentId === null) {
          ticketUpdates.assignedAgentId = actor.id;
        }
        if (ticket.status === 'new') {
          ticketUpdates.status = 'open';
        }
      }

      await tx
        .update(tickets)
        .set(ticketUpdates)
        .where(eq(tickets.id, ticket.id));

      return created ?? null;
    }, 'messages.create');

    if (txResult.isErr()) {
      return txResult;
    }

    if (!txResult.value) {
      return err(AppErrors.notFound('Ticket', ticketId));
    }

    const created = txResult.value;
    const dto: MessageDto = {
      id: created.id,
      message: created.message,
      ...(actor.role === 'agent'
        ? {
            isInternal: created.isInternal,
            aiAssisted: created.aiAssisted,
          }
        : {}),
      sender: {
        id: actor.id,
        name: actor.name,
        role: actor.role,
      },
      createdAt: created.createdAt.toISOString(),
    };

    return ok({ message: dto });
  },
};
