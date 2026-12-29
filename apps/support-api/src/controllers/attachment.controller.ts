import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import type { Request, Response } from 'express';
import {
  attachmentParamsSchema,
  createAttachmentUploadTokenRequestSchema,
  createAttachmentUploadTokenResponseDataSchema,
} from '@support-system/contracts';
import { AppErrors } from '@support-system/result';
import { Constants } from '@/config/constants.js';
import { validated } from '@/middlewares/validate.js';
import { attachmentService } from '@/services/attachment.service.js';
import appLogger from '@/utils/logger.js';
import { sendValidated } from '@/utils/response.js';
import { currentUser } from '@/utils/current-user.js';
import { unwrapOrThrow } from '@/utils/result.js';

function encodeContentDispositionFilename(filename: string): string {
  return encodeURIComponent(filename).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export const attachmentController = {
  async createUploadToken(req: Request, res: Response): Promise<void> {
    const user = currentUser(req);
    const input = validated(req, createAttachmentUploadTokenRequestSchema);
    const data = unwrapOrThrow(
      await attachmentService.createUploadToken(user, input),
    );

    appLogger.current().business('attachment', {
      action: 'create_upload_token',
      size_bytes: input.sizeBytes,
      access: data.access,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      createAttachmentUploadTokenResponseDataSchema,
      data,
    );
  },

  async download(req: Request, res: Response): Promise<void> {
    const user = currentUser(req);
    const { id: ticketId, attachmentId } = validated(
      req,
      attachmentParamsSchema,
    );
    const target = unwrapOrThrow(
      await attachmentService.getDownloadTarget(user, ticketId, attachmentId),
    );

    appLogger.current().business('attachment', {
      action: 'download',
      ticket_id: target.ticketId,
      attachment_id: target.id,
      size_bytes: target.sizeBytes,
    });

    res.setHeader('Content-Type', target.mimeType);
    res.setHeader('Content-Length', String(target.sizeBytes));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeContentDispositionFilename(target.originalName)}`,
    );

    await new Promise<void>((resolveStream, rejectStream) => {
      const stream = Readable.fromWeb(
        target.stream as unknown as NodeWebReadableStream<Uint8Array>,
      );
      stream.on('error', (cause) => {
        rejectStream(
          AppErrors.internal('Failed to stream attachment file', cause),
        );
      });
      res.on('finish', resolveStream);
      res.on('close', () => {
        stream.destroy();
        resolveStream();
      });
      stream.pipe(res);
    });
  },
};
