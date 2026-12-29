import { createReadStream } from 'node:fs';
import type { Request, Response } from 'express';
import type { AttachmentParams } from '@support-system/contracts';
import { AppErrors } from '@support-system/result';
import { getValidatedParams } from '@/middlewares/validate.js';
import { attachmentService } from '@/services/attachment.service.js';
import appLogger from '@/utils/logger.js';
import { unwrapOrThrow } from '@/utils/result.js';

function encodeContentDispositionFilename(filename: string): string {
  return encodeURIComponent(filename).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export const attachmentController = {
  async download(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const { id: ticketId, attachmentId } =
      getValidatedParams<AttachmentParams>(req);
    const target = unwrapOrThrow(
      await attachmentService.getDownloadTarget(
        req.user,
        ticketId,
        attachmentId,
      ),
    );

    appLogger.current().business('attachment', {
      action: 'download',
      ticket_id: target.ticketId,
      attachment_id: target.id,
      size_bytes: target.sizeBytes,
    });

    res.setHeader('Content-Type', target.mimeType);
    res.setHeader('Content-Length', String(target.sizeBytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeContentDispositionFilename(target.originalName)}`,
    );

    await new Promise<void>((resolveStream, rejectStream) => {
      const stream = createReadStream(target.fullPath);
      stream.on('error', (cause) => {
        rejectStream(
          AppErrors.internal('Failed to stream attachment file', cause),
        );
      });
      res.on('finish', resolveStream);
      res.on('close', resolveStream);
      stream.pipe(res);
    });
  },
};
