import { access } from 'node:fs/promises';
import { and, eq, ticketAttachments, tickets } from '@support-system/db';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import database from '@/utils/db.js';
import { resolveSafeUploadPath } from '@/utils/storage.js';

export interface AttachmentDownloadTarget {
  id: string;
  ticketId: string;
  fullPath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export const attachmentService = {
  async getDownloadTarget(
    actor: AuthenticatedUser,
    ticketId: string,
    attachmentId: string,
  ): Promise<Result<AttachmentDownloadTarget, AppError>> {
    const visibility =
      actor.role === 'agent' ? undefined : eq(tickets.customerId, actor.id);

    const lookup = await database.query(
      async (client) =>
        client
          .select({
            id: ticketAttachments.id,
            ticketId: ticketAttachments.ticketId,
            originalName: ticketAttachments.originalName,
            storedName: ticketAttachments.storedName,
            mimeType: ticketAttachments.mimeType,
            sizeBytes: ticketAttachments.sizeBytes,
          })
          .from(ticketAttachments)
          .innerJoin(tickets, eq(ticketAttachments.ticketId, tickets.id))
          .where(
            and(
              eq(ticketAttachments.id, attachmentId),
              eq(ticketAttachments.ticketId, ticketId),
              visibility,
            ),
          )
          .limit(1),
      'attachments.get_download_target',
    );

    if (lookup.isErr()) {
      return lookup;
    }

    const row = lookup.value[0];
    if (!row) {
      return err(AppErrors.notFound('Attachment', attachmentId));
    }

    const fullPath = resolveSafeUploadPath(row.storedName);
    try {
      await access(fullPath);
    } catch {
      return err(AppErrors.notFound('Attachment', attachmentId));
    }

    return ok({
      id: row.id,
      ticketId: row.ticketId,
      fullPath,
      originalName: row.originalName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
    });
  },
};
