import {
  agentUpdateTicketSchema,
  customerUpdateTicketSchema,
  type CreateTicketRequest,
  type ListTicketsQuery,
  type MessageDto,
  type PaginationMeta,
  type TicketAiAnalysisDto,
  type TicketAttachmentDto,
  type TicketCategory,
  type TicketDetailDto,
  type TicketListItemDto,
  type TicketPriority,
  type TicketStatsResponseData,
  type TicketStatus,
} from '@support-system/contracts';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  messages,
  or,
  sql,
  ticketAiAnalyses,
  ticketAttachments,
  tickets,
  users,
} from '@support-system/db';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import database from '@/utils/db.js';
import {
  buildPaginationMeta,
  calculateOffset,
  escapeLikePattern,
} from '@/utils/pagination.js';
import {
  deleteFilePathBestEffort,
  deleteStoredFileBestEffort,
  sanitizeOriginalFilename,
} from '@/utils/storage.js';

const AGENT_ONLY_UPDATE_KEYS = new Set([
  'status',
  'priority',
  'category',
  'assignedAgentId',
]);

const DESCRIPTION_PREVIEW_LENGTH = 160;

export interface UploadedAttachmentFile {
  originalname: string;
  filename: string;
  mimetype: string;
  size: number;
  path: string;
}

interface TicketCoreRow {
  id: string;
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  assignedAgentId: string | null;
  firstResponseAt: Date | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  customerId: string;
  customerName: string;
  customerEmail: string;
}

interface AssigneeSummary {
  id: string;
  name: string;
}

function visibilityPredicate(actor: AuthenticatedUser) {
  return actor.role === 'agent' ? undefined : eq(tickets.customerId, actor.id);
}

function toDescriptionPreview(description: string): string {
  if (description.length <= DESCRIPTION_PREVIEW_LENGTH) {
    return description;
  }
  return `${description.slice(0, DESCRIPTION_PREVIEW_LENGTH)}...`;
}

function toAssigneeDto(
  assignee: AssigneeSummary | null,
  actor: AuthenticatedUser,
): { id?: string; name: string } | null {
  if (!assignee) return null;
  return actor.role === 'agent'
    ? { id: assignee.id, name: assignee.name }
    : { name: assignee.name };
}

function toCustomerDto(
  row: Pick<TicketCoreRow, 'customerId' | 'customerName' | 'customerEmail'>,
  actor: AuthenticatedUser,
) {
  return actor.role === 'agent'
    ? {
        id: row.customerId,
        name: row.customerName,
        email: row.customerEmail,
      }
    : {
        id: row.customerId,
        name: row.customerName,
      };
}

function toTicketListItemDto(
  row: TicketCoreRow,
  assignee: AssigneeSummary | null,
  actor: AuthenticatedUser,
): TicketListItemDto {
  return {
    id: row.id,
    subject: row.subject,
    descriptionPreview: toDescriptionPreview(row.description),
    category: row.category,
    priority: row.priority,
    status: row.status,
    customer: toCustomerDto(row, actor),
    assignedAgent: toAssigneeDto(assignee, actor),
    ...(actor.role === 'agent'
      ? { firstResponseAt: row.firstResponseAt?.toISOString() ?? null }
      : {}),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toTicketDetailDto(
  row: TicketCoreRow,
  assignee: AssigneeSummary | null,
  attachments: TicketAttachmentDto[],
  ticketMessages: MessageDto[],
  aiAnalysis: TicketAiAnalysisDto | null,
  actor: AuthenticatedUser,
): TicketDetailDto {
  return {
    id: row.id,
    subject: row.subject,
    description: row.description,
    category: row.category,
    priority: row.priority,
    status: row.status,
    customer: toCustomerDto(row, actor),
    assignedAgent: toAssigneeDto(assignee, actor),
    attachments,
    ...(actor.role === 'agent'
      ? {
          aiAnalysis,
          firstResponseAt: row.firstResponseAt?.toISOString() ?? null,
        }
      : {}),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    messages: ticketMessages,
  };
}

export const ticketService = {
  async create(
    actor: AuthenticatedUser,
    input: CreateTicketRequest,
    file?: UploadedAttachmentFile,
  ): Promise<Result<{ ticket: TicketDetailDto }, AppError>> {
    const txResult = await database.tx(async (tx) => {
      const [created] = await tx
        .insert(tickets)
        .values({
          customerId: actor.id,
          subject: input.subject,
          description: input.description,
          category: input.category,
          priority: input.priority,
          status: 'new',
        })
        .returning({
          id: tickets.id,
          subject: tickets.subject,
          description: tickets.description,
          category: tickets.category,
          priority: tickets.priority,
          status: tickets.status,
          assignedAgentId: tickets.assignedAgentId,
          firstResponseAt: tickets.firstResponseAt,
          resolvedAt: tickets.resolvedAt,
          createdAt: tickets.createdAt,
          updatedAt: tickets.updatedAt,
        });

      if (!created) {
        return null;
      }

      const createdAttachments: TicketAttachmentDto[] = [];
      if (file) {
        const [att] = await tx
          .insert(ticketAttachments)
          .values({
            ticketId: created.id,
            uploadedBy: actor.id,
            originalName: sanitizeOriginalFilename(file.originalname),
            storedName: file.filename,
            mimeType: file.mimetype,
            sizeBytes: file.size,
          })
          .returning({
            id: ticketAttachments.id,
            originalName: ticketAttachments.originalName,
            mimeType: ticketAttachments.mimeType,
            sizeBytes: ticketAttachments.sizeBytes,
            createdAt: ticketAttachments.createdAt,
          });

        if (att) {
          createdAttachments.push({
            id: att.id,
            originalName: att.originalName,
            mimeType: att.mimeType,
            sizeBytes: att.sizeBytes,
            createdAt: att.createdAt.toISOString(),
          });
        }
      }

      return { created, attachments: createdAttachments };
    }, 'tickets.create');

    if (txResult.isErr()) {
      if (file?.path) {
        await deleteFilePathBestEffort(file.path);
      }
      return txResult;
    }

    if (!txResult.value) {
      if (file?.path) {
        await deleteFilePathBestEffort(file.path);
      }
      return err(AppErrors.internal('Failed to create ticket'));
    }

    const { created, attachments } = txResult.value;
    const coreRow: TicketCoreRow = {
      ...created,
      customerId: actor.id,
      customerName: actor.name,
      customerEmail: actor.email,
    };

    return ok({
      ticket: toTicketDetailDto(coreRow, null, attachments, [], null, actor),
    });
  },

  async list(
    actor: AuthenticatedUser,
    query: ListTicketsQuery,
  ): Promise<
    Result<{ items: TicketListItemDto[]; meta: PaginationMeta }, AppError>
  > {
    const conditions = [visibilityPredicate(actor)];

    if (query.status) {
      conditions.push(eq(tickets.status, query.status));
    }
    if (query.priority) {
      conditions.push(eq(tickets.priority, query.priority));
    }
    if (query.category) {
      conditions.push(eq(tickets.category, query.category));
    }

    if (actor.role === 'agent' && query.assignedTo) {
      if (query.assignedTo === 'me') {
        conditions.push(eq(tickets.assignedAgentId, actor.id));
      } else if (query.assignedTo === 'unassigned') {
        conditions.push(isNull(tickets.assignedAgentId));
      } else {
        conditions.push(eq(tickets.assignedAgentId, query.assignedTo));
      }
    }

    if (query.q && query.q.length > 0) {
      const pattern = `%${escapeLikePattern(query.q)}%`;
      const searchCond =
        actor.role === 'agent'
          ? or(
              ilike(tickets.subject, pattern),
              ilike(tickets.description, pattern),
              ilike(users.name, pattern),
              ilike(users.email, pattern),
            )
          : or(
              ilike(tickets.subject, pattern),
              ilike(tickets.description, pattern),
            );
      conditions.push(searchCond);
    }

    const whereClause = and(...conditions.filter(Boolean));
    const offset = calculateOffset(query.page, query.limit);

    const priorityRank = sql<number>`CASE ${tickets.priority}
      WHEN 'urgent' THEN 4
      WHEN 'high' THEN 3
      WHEN 'medium' THEN 2
      ELSE 1
    END`;

    const direction = query.order === 'asc' ? asc : desc;
    const primaryOrder =
      query.sort === 'priority'
        ? direction(priorityRank)
        : query.sort === 'createdAt'
          ? direction(tickets.createdAt)
          : direction(tickets.updatedAt);

    const listResult = await database.query(async (client) => {
      const [totalRow, rows] = await Promise.all([
        client
          .select({ total: count() })
          .from(tickets)
          .innerJoin(users, eq(tickets.customerId, users.id))
          .where(whereClause),
        client
          .select({
            id: tickets.id,
            subject: tickets.subject,
            description: tickets.description,
            category: tickets.category,
            priority: tickets.priority,
            status: tickets.status,
            assignedAgentId: tickets.assignedAgentId,
            firstResponseAt: tickets.firstResponseAt,
            resolvedAt: tickets.resolvedAt,
            createdAt: tickets.createdAt,
            updatedAt: tickets.updatedAt,
            customerId: users.id,
            customerName: users.name,
            customerEmail: users.email,
          })
          .from(tickets)
          .innerJoin(users, eq(tickets.customerId, users.id))
          .where(whereClause)
          .orderBy(primaryOrder, desc(tickets.updatedAt), desc(tickets.id))
          .limit(query.limit)
          .offset(offset),
      ]);

      const assigneeIds = [
        ...new Set(
          rows
            .map((r) => r.assignedAgentId)
            .filter((id): id is string => id !== null),
        ),
      ];

      const assigneeMap = new Map<string, AssigneeSummary>();
      if (assigneeIds.length > 0) {
        const assigneeRows = await client
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, assigneeIds));
        for (const a of assigneeRows) {
          assigneeMap.set(a.id, a);
        }
      }

      return {
        total: Number(totalRow[0]?.total ?? 0),
        rows,
        assigneeMap,
      };
    }, 'tickets.list');

    if (listResult.isErr()) {
      return listResult;
    }

    const { total, rows, assigneeMap } = listResult.value;
    const items = rows.map((row) =>
      toTicketListItemDto(
        row,
        row.assignedAgentId
          ? (assigneeMap.get(row.assignedAgentId) ?? null)
          : null,
        actor,
      ),
    );

    return ok({
      items,
      meta: buildPaginationMeta(query.page, query.limit, total),
    });
  },

  async stats(): Promise<Result<TicketStatsResponseData, AppError>> {
    const grouped = await database.query(
      async (client) =>
        client
          .select({
            status: tickets.status,
            total: count(),
          })
          .from(tickets)
          .groupBy(tickets.status),
      'tickets.stats',
    );

    if (grouped.isErr()) {
      return grouped;
    }

    const counts: TicketStatsResponseData = {
      total: 0,
      new: 0,
      open: 0,
      inProgress: 0,
      resolved: 0,
    };

    for (const row of grouped.value) {
      const value = Number(row.total);
      counts.total += value;
      switch (row.status) {
        case 'new':
          counts.new = value;
          break;
        case 'open':
          counts.open = value;
          break;
        case 'in_progress':
          counts.inProgress = value;
          break;
        case 'resolved':
          counts.resolved = value;
          break;
      }
    }

    return ok(counts);
  },

  async getById(
    actor: AuthenticatedUser,
    ticketId: string,
  ): Promise<Result<{ ticket: TicketDetailDto }, AppError>> {
    const detail = await database.query(async (client) => {
      const [row] = await client
        .select({
          id: tickets.id,
          subject: tickets.subject,
          description: tickets.description,
          category: tickets.category,
          priority: tickets.priority,
          status: tickets.status,
          assignedAgentId: tickets.assignedAgentId,
          firstResponseAt: tickets.firstResponseAt,
          resolvedAt: tickets.resolvedAt,
          createdAt: tickets.createdAt,
          updatedAt: tickets.updatedAt,
          customerId: users.id,
          customerName: users.name,
          customerEmail: users.email,
        })
        .from(tickets)
        .innerJoin(users, eq(tickets.customerId, users.id))
        .where(and(eq(tickets.id, ticketId), visibilityPredicate(actor)))
        .limit(1);

      if (!row) {
        return null;
      }

      // Customers NEVER see internal notes or AI analyses; filtered in SQL.
      const messageWhere =
        actor.role === 'agent'
          ? eq(messages.ticketId, ticketId)
          : and(
              eq(messages.ticketId, ticketId),
              eq(messages.isInternal, false),
            );

      const [attachmentRows, messageRows, assigneeRows, aiRows] =
        await Promise.all([
          client
            .select({
              id: ticketAttachments.id,
              originalName: ticketAttachments.originalName,
              mimeType: ticketAttachments.mimeType,
              sizeBytes: ticketAttachments.sizeBytes,
              createdAt: ticketAttachments.createdAt,
            })
            .from(ticketAttachments)
            .where(eq(ticketAttachments.ticketId, ticketId))
            .orderBy(asc(ticketAttachments.createdAt)),
          client
            .select({
              id: messages.id,
              message: messages.message,
              isInternal: messages.isInternal,
              aiAssisted: messages.aiAssisted,
              createdAt: messages.createdAt,
              senderId: users.id,
              senderName: users.name,
              senderRole: users.role,
            })
            .from(messages)
            .innerJoin(users, eq(messages.senderId, users.id))
            .where(messageWhere)
            .orderBy(asc(messages.createdAt)),
          row.assignedAgentId
            ? client
                .select({ id: users.id, name: users.name })
                .from(users)
                .where(eq(users.id, row.assignedAgentId))
                .limit(1)
            : Promise.resolve([]),
          actor.role === 'agent'
            ? client
                .select({
                  category: ticketAiAnalyses.category,
                  priority: ticketAiAnalyses.priority,
                  summary: ticketAiAnalyses.summary,
                  suggestedResolution: ticketAiAnalyses.suggestedResolution,
                  model: ticketAiAnalyses.model,
                  createdAt: ticketAiAnalyses.createdAt,
                })
                .from(ticketAiAnalyses)
                .where(eq(ticketAiAnalyses.ticketId, ticketId))
                .limit(1)
            : Promise.resolve([]),
        ]);

      return {
        row,
        assignee: assigneeRows[0] ?? null,
        attachments: attachmentRows,
        messages: messageRows,
        aiAnalysis: aiRows[0] ?? null,
      };
    }, 'tickets.get_by_id');

    if (detail.isErr()) {
      return detail;
    }

    if (!detail.value) {
      return err(AppErrors.notFound('Ticket', ticketId));
    }

    const {
      row,
      assignee,
      attachments,
      messages: msgRows,
      aiAnalysis,
    } = detail.value;

    const attachmentDtos: TicketAttachmentDto[] = attachments.map((att) => ({
      id: att.id,
      originalName: att.originalName,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      createdAt: att.createdAt.toISOString(),
    }));

    const messageDtos: MessageDto[] = msgRows.map((m) => ({
      id: m.id,
      message: m.message,
      ...(actor.role === 'agent'
        ? {
            isInternal: m.isInternal,
            aiAssisted: m.aiAssisted,
          }
        : {}),
      sender: {
        id: m.senderId,
        name: m.senderName,
        role: m.senderRole,
      },
      createdAt: m.createdAt.toISOString(),
    }));

    const aiDto: TicketAiAnalysisDto | null = aiAnalysis
      ? {
          category: aiAnalysis.category,
          priority: aiAnalysis.priority,
          summary: aiAnalysis.summary,
          suggestedResolution: aiAnalysis.suggestedResolution,
          model: aiAnalysis.model,
          createdAt: aiAnalysis.createdAt.toISOString(),
        }
      : null;

    return ok({
      ticket: toTicketDetailDto(
        row,
        assignee,
        attachmentDtos,
        messageDtos,
        aiDto,
        actor,
      ),
    });
  },

  async update(
    actor: AuthenticatedUser,
    ticketId: string,
    rawBody: unknown,
  ): Promise<Result<{ ticket: TicketDetailDto }, AppError>> {
    if (
      typeof rawBody !== 'object' ||
      rawBody === null ||
      Array.isArray(rawBody)
    ) {
      return err(
        AppErrors.validation('Validation failed', {
          issues: [
            { path: 'body', message: 'Request body must be a JSON object' },
          ],
        }),
      );
    }

    if (actor.role === 'customer') {
      const providedKeys = Object.keys(rawBody as Record<string, unknown>);
      if (providedKeys.some((key) => AGENT_ONLY_UPDATE_KEYS.has(key))) {
        return err(
          AppErrors.forbidden(
            'Customers cannot update ticket status, priority, category, or assignment',
            { resource: 'ticket', action: 'update_agent_fields' },
          ),
        );
      }

      const parsed = customerUpdateTicketSchema.safeParse(rawBody);
      if (!parsed.success) {
        return err(
          AppErrors.validation('Validation failed', {
            issues: parsed.error.issues.map((issue) => ({
              path: issue.path.map(String).join('.') || 'body',
              message: issue.message,
            })),
          }),
        );
      }

      const input = parsed.data;
      const txResult = await database.tx(async (tx) => {
        const [current] = await tx
          .select({ id: tickets.id, status: tickets.status })
          .from(tickets)
          .where(
            and(eq(tickets.id, ticketId), eq(tickets.customerId, actor.id)),
          )
          .for('update')
          .limit(1);

        if (!current) {
          return { outcome: 'not_found' as const };
        }
        if (current.status !== 'new') {
          return { outcome: 'not_new' as const };
        }

        await tx
          .update(tickets)
          .set({
            ...(input.subject !== undefined ? { subject: input.subject } : {}),
            ...(input.description !== undefined
              ? { description: input.description }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(tickets.id, current.id));

        return { outcome: 'updated' as const };
      }, 'tickets.update.customer');

      if (txResult.isErr()) {
        return txResult;
      }
      if (txResult.value.outcome === 'not_found') {
        return err(AppErrors.notFound('Ticket', ticketId));
      }
      if (txResult.value.outcome === 'not_new') {
        return err(
          AppErrors.forbidden(
            'Customers can only edit a ticket while its status is "new"',
            { resource: 'ticket', action: 'update_non_new' },
          ),
        );
      }

      return this.getById(actor, ticketId);
    }

    // Agent update path
    const parsed = agentUpdateTicketSchema.safeParse(rawBody);
    if (!parsed.success) {
      return err(
        AppErrors.validation('Validation failed', {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.map(String).join('.') || 'body',
            message: issue.message,
          })),
        }),
      );
    }

    const input = parsed.data;
    const txResult = await database.tx(async (tx) => {
      const [current] = await tx
        .select({
          id: tickets.id,
          status: tickets.status,
          resolvedAt: tickets.resolvedAt,
        })
        .from(tickets)
        .where(eq(tickets.id, ticketId))
        .for('update')
        .limit(1);

      if (!current) {
        return { outcome: 'not_found' as const };
      }

      if (
        input.assignedAgentId !== undefined &&
        input.assignedAgentId !== null
      ) {
        const [agent] = await tx
          .select({ id: users.id, role: users.role })
          .from(users)
          .where(eq(users.id, input.assignedAgentId))
          .limit(1);

        if (!agent || agent.role !== 'agent') {
          return { outcome: 'invalid_agent' as const };
        }
      }

      const now = new Date();
      let nextStatus: TicketStatus = input.status ?? current.status;
      if (
        input.status === undefined &&
        input.assignedAgentId !== undefined &&
        input.assignedAgentId !== null &&
        current.status === 'new'
      ) {
        nextStatus = 'open';
      }

      let nextResolvedAt: Date | null = current.resolvedAt;
      if (nextStatus === 'resolved' && current.status !== 'resolved') {
        nextResolvedAt = now;
      } else if (nextStatus !== 'resolved') {
        nextResolvedAt = null;
      }

      await tx
        .update(tickets)
        .set({
          status: nextStatus,
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.assignedAgentId !== undefined
            ? { assignedAgentId: input.assignedAgentId }
            : {}),
          resolvedAt: nextResolvedAt,
          updatedAt: now,
        })
        .where(eq(tickets.id, current.id));

      return { outcome: 'updated' as const };
    }, 'tickets.update.agent');

    if (txResult.isErr()) {
      return txResult;
    }
    if (txResult.value.outcome === 'not_found') {
      return err(AppErrors.notFound('Ticket', ticketId));
    }
    if (txResult.value.outcome === 'invalid_agent') {
      return err(
        AppErrors.validation('Validation failed', {
          issues: [
            {
              path: 'assignedAgentId',
              message: 'Assigned user must be an existing support agent',
            },
          ],
        }),
      );
    }

    return this.getById(actor, ticketId);
  },

  async remove(
    actor: AuthenticatedUser,
    ticketId: string,
  ): Promise<Result<void, AppError>> {
    const txResult = await database.tx(async (tx) => {
      const [current] = await tx
        .select({ id: tickets.id, status: tickets.status })
        .from(tickets)
        .where(and(eq(tickets.id, ticketId), visibilityPredicate(actor)))
        .for('update')
        .limit(1);

      if (!current) {
        return { outcome: 'not_found' as const };
      }

      if (actor.role === 'customer' && current.status !== 'new') {
        return { outcome: 'not_new' as const };
      }

      const files = await tx
        .select({ storedName: ticketAttachments.storedName })
        .from(ticketAttachments)
        .where(eq(ticketAttachments.ticketId, current.id));

      await tx.delete(tickets).where(eq(tickets.id, current.id));

      return {
        outcome: 'deleted' as const,
        storedNames: files.map((f) => f.storedName),
      };
    }, 'tickets.remove');

    if (txResult.isErr()) {
      return txResult;
    }

    if (txResult.value.outcome === 'not_found') {
      return err(AppErrors.notFound('Ticket', ticketId));
    }
    if (txResult.value.outcome === 'not_new') {
      return err(
        AppErrors.forbidden(
          'Customers can only delete a ticket while its status is "new"',
          { resource: 'ticket', action: 'delete_non_new' },
        ),
      );
    }

    // Best-effort post-commit disk cleanup for deleted attachment files.
    await Promise.all(
      txResult.value.storedNames.map((name) =>
        deleteStoredFileBestEffort(name),
      ),
    );

    return ok(undefined);
  },
};
