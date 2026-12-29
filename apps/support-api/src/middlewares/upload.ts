import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppErrors, isAppError } from '@support-system/result';
import config from '@/config/environment.js';
import { resolveUploadDir, validateAttachmentType } from '@/utils/storage.js';

function createTicketUploadMiddleware() {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        cb(null, resolveUploadDir());
      } catch (error) {
        cb(error instanceof Error ? error : new Error(String(error)), '');
      }
    },
    filename: (_req, file, cb) => {
      const checked = validateAttachmentType(file.mimetype, file.originalname);
      if (!checked.ok) {
        cb(
          AppErrors.validation('Validation failed', {
            issues: [{ path: 'attachment', message: checked.reason }],
          }),
          '',
        );
        return;
      }
      cb(null, `${randomUUID()}${checked.extension}`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: config.upload.maxBytes,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      const checked = validateAttachmentType(file.mimetype, file.originalname);
      if (!checked.ok) {
        cb(
          AppErrors.validation('Validation failed', {
            issues: [{ path: 'attachment', message: checked.reason }],
          }),
        );
        return;
      }
      cb(null, true);
    },
  }).single('attachment');
}

function mapMulterError(error: unknown): unknown {
  if (isAppError(error)) {
    return error;
  }

  if (error instanceof multer.MulterError) {
    switch (error.code) {
      case 'LIMIT_FILE_SIZE':
        return AppErrors.validation('Validation failed', {
          issues: [
            {
              path: 'attachment',
              message: `Attachment exceeds maximum size of ${Math.floor(config.upload.maxBytes / (1024 * 1024))} MB`,
            },
          ],
        });
      case 'LIMIT_FILE_COUNT':
      case 'LIMIT_UNEXPECTED_FILE':
        return AppErrors.validation('Validation failed', {
          issues: [
            {
              path: 'attachment',
              message:
                'Only one attachment file is allowed under field "attachment"',
            },
          ],
        });
      default:
        return AppErrors.validation('Validation failed', {
          issues: [{ path: 'attachment', message: error.message }],
        });
    }
  }

  return error;
}

export function optionalTicketAttachment(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    next();
    return;
  }

  const singleUpload = createTicketUploadMiddleware();
  singleUpload(req, res, (error: unknown) => {
    if (error) {
      next(mapMulterError(error));
      return;
    }
    next();
  });
}
