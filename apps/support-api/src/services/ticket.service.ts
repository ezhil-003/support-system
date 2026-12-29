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
  isPgUniqueViolation,
  messages,
  or,
  ticketAiAnalyses,
  ticketAttachments,
  tickets,
  users,
  type SQL,
} from '@support-system/db';
import {
  AppErrors,
  err,
  isAppError,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import { enqueueClassification } from '@/ai/queue.js';
import config from '@/config/environment.js';
import type {
  AuthenticatedUser,
  UploadedAttachment,
} from '@/types/express.d.ts';
import database from '@/utils/db.js';
import {
  runOnce,
  type IdempotencyRequest,
  type Replayable,
} from '@/utils/idempotency.js';
import {
  buildPaginationMeta,
  calculateOffset,
  escapeLikePattern,
} from '@/utils/pagination.js';
import {
  buildAttachmentPathname,
  deleteBlobsBestEffort,
  getBlobStorage,
  isOwnedAttachmentPathname,
  sanitizeOriginalFilename,
  validateAttachmentType,
} from '@/utils/storage.js';

const AGENT_ONLY_UPDATE_KEYS = new Set([
  'status',
  'priority',
  'category',
  'assignedAgentId',
]);

const DESCRIPTION_PREVIEW_LENGTH = 160;

interface ResolvedTicketAttachment {
  originalName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  /** False when the browser put it in storage itself. */
  uploadedHere: boolean;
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
  version: number;
}

interface AssigneeSummary {
  id: string;
  name: string;
}

function visibilityPredicate(actor: AuthenticatedUser) {
  return actor.role === 'agent' ? undefined : eq(tickets.customerId, actor.id);
}

/**
 * Matching tickets by text and by customer are separate, UNIONed lookups: one OR
 * across both tables can't use the trigram indexes and reads every ticket.
 */
function searchPredicate(actor: AuthenticatedUser, term: string): SQL {
  const pattern = `%${escapeLikePattern(term)}%`;
  const client = database.client();
  const byText = client
    .select({ id: tickets.id })
    .from(tickets)
    .where(
      or(ilike(tickets.subject, pattern), ilike(tickets.description, pattern)),
    );
  if (actor.role !== 'agent') {
    return inArray(tickets.id, byText);
  }
  const byCustomer = client
    .select({ id: tickets.id })
    .from(tickets)
    .innerJoin(users, eq(tickets.customerId, users.id))
    .where(or(ilike(users.name, pattern), ilike(users.email, pattern)));
  return inArray(tickets.id, byText.union(byCustomer));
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
          version: row.version,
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
    uploadedFile?: UploadedAttachment,
    idempotency?: IdempotencyRequest,
  ): Promise<Result<Replayable<{ ticket: TicketDetailDto }>, AppError>> {
    if (uploadedFile && input.attachment) {
      return err(
        AppErrors.validation('Validation failed', {
          issues: [
            {
              path: 'attachment',
              message:
                'Provide either a multipart attachment or an uploaded blob reference, not both',
            },
          ],
        }),
      );
    }

    let attachmentRecord: ResolvedTicketAttachment | undefined;

    if (uploadedFile) {
      const checked = validateAttachmentType(
        uploadedFile.mimeType,
        uploadedFile.originalName,
      );
      if (!checked.ok) {
        return err(
          AppErrors.validation('Validation failed', {
            issues: [{ path: 'attachment', message: checked.reason }],
          }),
        );
      }

      const pathname = buildAttachmentPathname(actor.id, checked.extension);
      try {
        const stored = await getBlobStorage().put({
          pathname,
          body: uploadedFile.buffer,
          contentType: checked.mimeType,
        });
        attachmentRecord = {
          originalName: sanitizeOriginalFilename(uploadedFile.originalName),
          storedName: stored.pathname,
          mimeType: checked.mimeType,
          sizeBytes: stored.size,
          uploadedHere: true,
        };
      } catch (cause) {
        return err(
          isAppError(cause)
            ? cause
            : AppErrors.externalService(
                'Vercel Blob',
                'Failed to store attachment',
                { cause },
              ),
        );
      }
    } else if (input.attachment) {
      const { pathname, originalName } = input.attachment;
      if (!isOwnedAttachmentPathname(actor.id, pathname)) {
        return err(
          AppErrors.validation('Validation failed', {
            issues: [
              { path: 'attachment', message: 'Invalid attachment reference' },
            ],
          }),
        );
      }

      let meta;
      try {
        meta = await getBlobStorage().head(pathname);
      } catch (cause) {
        return err(
          isAppError(cause)
            ? cause
            : AppErrors.externalService(
                'Vercel Blob',
                'Failed to verify uploaded attachment',
                { cause },
              ),
        );
      }

      if (!meta) {
        return err(
          AppErrors.validation('Validation failed', {
            issues: [
              {
                path: 'attachment',
                message: 'Uploaded attachment not found or expired',
              },
            ],
          }),
        );
      }

      if (meta.size <= 0 || meta.size > config.upload.maxBytes) {
        await deleteBlobsBestEffort(pathname);
        return err(
          AppErrors.validation('Validation failed', {
            issues: [
              {
                path: 'attachment',
                message: `Attachment exceeds maximum size of ${Math.floor(config.upload.maxBytes / (1024 * 1024))} MB`,
              },
            ],
          }),
        );
      }

      const checked = validateAttachmentType(meta.contentType, originalName);
      if (!checked.ok) {
        await deleteBlobsBestEffort(pathname);
        return err(
          AppErrors.validation('Validation failed', {
            issues: [{ path: 'attachment', message: checked.reason }],
          }),
        );
      }

      attachmentRecord = {
        originalName: sanitizeOriginalFilename(originalName),
        storedName: meta.pathname,
        mimeType: checked.mimeType,
        sizeBytes: meta.size,
        uploadedHere: false,
      };
    }

    const result = await database.tx(
      async (tx) =>
        runOnce(tx, idempotency, async () => {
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
            .returning();
          if (!created) {
            throw AppErrors.internal('Failed to create ticket');
          }

          const attachments: TicketAttachmentDto[] = [];
          if (attachmentRecord) {
            const { uploadedHere: _, ...file } = attachmentRecord;
            const [saved] = await tx
              .insert(ticketAttachments)
              .values({ ...file, ticketId: created.id, uploadedBy: actor.id })
              .returning();
            if (!saved) {
              throw AppErrors.internal('Failed to save attachment');
            }
            attachments.push({
              id: saved.id,
              originalName: saved.originalName,
              mimeType: saved.mimeType,
              sizeBytes: saved.sizeBytes,
              createdAt: saved.createdAt.toISOString(),
            });
          }

          await enqueueClassification(tx, created.id);

          const core: TicketCoreRow = {
            ...created,
            customerName: actor.name,
            customerEmail: actor.email,
          };
          return {
            ticket: toTicketDetailDto(core, null, attachments, [], null, actor),
          };
        }),
      'tickets.create',
    );

    // A failed or replayed create leaves the copy this request stored unused.
    // A blob the browser uploaded stays: a retry names the same one, and it may
    // already belong to the ticket the first attempt created.
    if (
      attachmentRecord?.uploadedHere &&
      (result.isErr() || result.value.replayed)
    ) {
      await deleteBlobsBestEffort(attachmentRecord.storedName);
    }
    if (result.isErr() && isPgUniqueViolation(result.error.cause)) {
      return err(
        AppErrors.conflict('This attachment is already linked to a ticket', {
          resource: 'attachment',
          field: 'attachment.pathname',
        }),
      );
    }
    return result;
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

    if (query.q) {
      conditions.push(searchPredicate(actor, query.q));
    }

    const whereClause = and(...conditions.filter(Boolean));
    const offset = calculateOffset(query.page, query.limit);

    // Each list matches an index read in one direction. The priority enum is
    // declared low to urgent, so Postgres already sorts it by urgency.
    const direction = query.order === 'asc' ? asc : desc;
    const sortColumns = {
      priority: [tickets.priority, tickets.updatedAt, tickets.id],
      createdAt: [tickets.createdAt, tickets.id],
      updatedAt: [tickets.updatedAt, tickets.id],
    }[query.sort];

    const listResult = await database.query(async (client) => {
      const [totalRow, rows] = await Promise.all([
        client.select({ total: count() }).from(tickets).where(whereClause),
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
            version: tickets.version,
            customerId: users.id,
            customerName: users.name,
            customerEmail: users.email,
          })
          .from(tickets)
          .innerJoin(users, eq(tickets.customerId, users.id))
          .where(whereClause)
          .orderBy(...sortColumns.map((column) => direction(column)))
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
          version: tickets.version,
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
            .orderBy(asc(messages.createdAt), asc(messages.id)),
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
                  sentiment: ticketAiAnalyses.sentiment,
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
          sentiment: aiAnalysis.sentiment,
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
          .select({
            id: tickets.id,
            status: tickets.status,
            version: tickets.version,
          })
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
            version: current.version + 1,
            updatedAt: new Date(),
          })
          .where(eq(tickets.id, current.id));

        // The analysis described the old text.
        await enqueueClassification(tx, current.id);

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
          version: tickets.version,
        })
        .from(tickets)
        .where(eq(tickets.id, ticketId))
        .for('update')
        .limit(1);

      if (!current) {
        return { outcome: 'not_found' as const };
      }
      if (
        input.expectedVersion !== undefined &&
        input.expectedVersion !== current.version
      ) {
        return { outcome: 'stale' as const };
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
          version: current.version + 1,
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
    if (txResult.value.outcome === 'stale') {
      return err(
        AppErrors.conflict(
          'This ticket changed since you opened it. Check the latest version and try again.',
          { resource: 'ticket', field: 'expectedVersion' },
        ),
      );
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

    // Best-effort post-commit blob cleanup for deleted attachment files.
    await deleteBlobsBestEffort(txResult.value.storedNames);

    return ok(undefined);
  },
};
