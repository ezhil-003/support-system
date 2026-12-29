import type {
  CreateAttachmentUploadTokenRequest,
  CreateAttachmentUploadTokenResponseData,
} from '@support-system/contracts';
import { and, eq, ticketAttachments, tickets } from '@support-system/db';
import {
  AppErrors,
  err,
  isAppError,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import config from '@/config/environment.js';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import database from '@/utils/db.js';
import {
  buildAttachmentPathname,
  getBlobStorage,
  isSafeStoredPathname,
  validateAttachmentType,
} from '@/utils/storage.js';

const UPLOAD_TOKEN_TTL_MS = 5 * 60_000;

export interface AttachmentDownloadTarget {
  id: string;
  ticketId: string;
  stream: ReadableStream<Uint8Array>;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export const attachmentService = {
  async createUploadToken(
    actor: AuthenticatedUser,
    input: CreateAttachmentUploadTokenRequest,
  ): Promise<Result<CreateAttachmentUploadTokenResponseData, AppError>> {
    if (input.sizeBytes > config.upload.maxBytes) {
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

    const checked = validateAttachmentType(input.mimeType, input.filename);
    if (!checked.ok) {
      return err(
        AppErrors.validation('Validation failed', {
          issues: [{ path: 'attachment', message: checked.reason }],
        }),
      );
    }

    const pathname = buildAttachmentPathname(actor.id, checked.extension);

    try {
      const token = await getBlobStorage().createClientUploadToken({
        pathname,
        contentType: checked.mimeType,
        maxBytes: config.upload.maxBytes,
        validUntilMs: Date.now() + UPLOAD_TOKEN_TTL_MS,
      });
      return ok(token);
    } catch (cause) {
      return err(
        isAppError(cause)
          ? cause
          : AppErrors.externalService(
              'Vercel Blob',
              'Failed to generate attachment upload token',
              { cause },
            ),
      );
    }
  },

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
    if (!row || !isSafeStoredPathname(row.storedName)) {
      return err(AppErrors.notFound('Attachment', attachmentId));
    }

    try {
      const blob = await getBlobStorage().get(row.storedName);
      if (!blob) {
        return err(AppErrors.notFound('Attachment', attachmentId));
      }

      return ok({
        id: row.id,
        ticketId: row.ticketId,
        stream: blob.stream,
        originalName: row.originalName,
        mimeType: row.mimeType,
        sizeBytes: row.sizeBytes,
      });
    } catch (cause) {
      return err(
        isAppError(cause)
          ? cause
          : AppErrors.externalService(
              'Vercel Blob',
              'Failed to fetch attachment from storage',
              { cause },
            ),
      );
    }
  },
};
