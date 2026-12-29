import type { NextFunction, Request, Response } from 'express';
import { AppErrors } from '@support-system/result';
import config from '@/config/environment.js';
import { validateAttachmentType } from '@/utils/storage.js';

// Allow multipart boundaries and text fields on top of the attachment limit.
const MULTIPART_OVERHEAD_BYTES = 256 * 1024;
const FORBIDDEN_FIELD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function maxSizeValidationError() {
  return AppErrors.validation('Validation failed', {
    issues: [
      {
        path: 'attachment',
        message: `Attachment exceeds maximum size of ${Math.floor(config.upload.maxBytes / (1024 * 1024))} MB`,
      },
    ],
  });
}

function readBoundedBody(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('aborted', onAborted);
      rejectBody(error);
    };

    const onData = (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        req.pause();
        fail(maxSizeValidationError());
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      resolveBody(Buffer.concat(chunks, totalBytes));
    };

    const onError = (cause: Error) => {
      fail(
        AppErrors.validation('Malformed multipart request body', {
          issues: [{ path: 'attachment', message: cause.message }],
        }),
      );
    };

    const onAborted = () => {
      fail(
        AppErrors.validation('Upload stream aborted before completion', {
          issues: [{ path: 'attachment', message: 'Upload aborted' }],
        }),
      );
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

export async function optionalTicketAttachment(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    next();
    return;
  }

  try {
    const contentLengthHeader = req.headers['content-length'];
    const declaredLength = contentLengthHeader
      ? Number.parseInt(contentLengthHeader, 10)
      : Number.NaN;
    const maxBodyBytes = config.upload.maxBytes + MULTIPART_OVERHEAD_BYTES;

    if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
      next(maxSizeValidationError());
      return;
    }

    const rawBody = await readBoundedBody(req, maxBodyBytes);

    let formData: FormData;
    try {
      formData = await new Response(new Uint8Array(rawBody), {
        headers: { 'content-type': contentType },
      }).formData();
    } catch {
      next(
        AppErrors.validation('Validation failed', {
          issues: [
            {
              path: 'attachment',
              message: 'Malformed multipart/form-data body',
            },
          ],
        }),
      );
      return;
    }

    const fields: Record<string, string> = {};
    let fileCount = 0;

    for (const [fieldName, value] of formData.entries()) {
      if (typeof value === 'string') {
        if (!FORBIDDEN_FIELD_KEYS.has(fieldName)) {
          fields[fieldName] = value;
        }
        continue;
      }

      if (fieldName !== 'attachment' || fileCount >= 1) {
        next(
          AppErrors.validation('Validation failed', {
            issues: [
              {
                path: 'attachment',
                message:
                  'Only one attachment file is allowed under field "attachment"',
              },
            ],
          }),
        );
        return;
      }

      fileCount += 1;

      if (value.size === 0) {
        next(
          AppErrors.validation('Validation failed', {
            issues: [
              {
                path: 'attachment',
                message: 'Attachment file cannot be empty',
              },
            ],
          }),
        );
        return;
      }

      if (value.size > config.upload.maxBytes) {
        next(maxSizeValidationError());
        return;
      }

      const checked = validateAttachmentType(value.type, value.name);
      if (!checked.ok) {
        next(
          AppErrors.validation('Validation failed', {
            issues: [{ path: 'attachment', message: checked.reason }],
          }),
        );
        return;
      }

      req.uploadedAttachment = {
        originalName: value.name,
        mimeType: checked.mimeType,
        sizeBytes: value.size,
        buffer: Buffer.from(await value.arrayBuffer()),
      };
    }

    req.body = fields;
    next();
  } catch (error) {
    next(error);
  }
}
