import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { basename, extname, resolve, sep } from 'node:path';
import { AppErrors } from '@support-system/result';
import config from '@/config/environment.js';
import appLogger from '@/utils/logger.js';

export const ALLOWED_ATTACHMENT_MIME_EXTENSIONS: Readonly<
  Record<string, readonly string[]>
> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
};

export function resolveUploadDir(): string {
  const dir = resolve(config.upload.dir);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function sanitizeOriginalFilename(rawName: string): string {
  const base = basename(rawName.replaceAll('\\', '/'));
  let withoutControl = '';
  for (let i = 0; i < base.length; i += 1) {
    const code = base.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      withoutControl += base[i];
    }
  }
  const cleaned = withoutControl.replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) {
    return 'attachment';
  }
  return cleaned.slice(0, 255);
}

export function validateAttachmentType(
  mimeType: string,
  originalName: string,
): { ok: true; extension: string } | { ok: false; reason: string } {
  const normalizedMime = mimeType.trim().toLowerCase();
  const allowedExts = ALLOWED_ATTACHMENT_MIME_EXTENSIONS[normalizedMime];
  if (!allowedExts) {
    return {
      ok: false,
      reason:
        'Unsupported file type. Allowed types: PNG, JPEG, WebP, PDF, or plain text',
    };
  }

  const ext = extname(originalName).toLowerCase();
  if (!ext || !allowedExts.includes(ext)) {
    return {
      ok: false,
      reason: `File extension "${ext || '(none)'}" does not match content type "${normalizedMime}"`,
    };
  }

  return { ok: true, extension: ext };
}

export function resolveSafeUploadPath(storedName: string): string {
  const uploadDir = resolveUploadDir();
  const candidate = resolve(uploadDir, storedName);
  const safePrefix = uploadDir.endsWith(sep) ? uploadDir : `${uploadDir}${sep}`;

  if (!candidate.startsWith(safePrefix)) {
    throw AppErrors.internal('Invalid attachment storage path');
  }

  return candidate;
}

export async function deleteFilePathBestEffort(
  filePath: string,
): Promise<void> {
  try {
    await unlink(filePath);
  } catch (cause) {
    const code =
      typeof cause === 'object' && cause !== null && 'code' in cause
        ? String(cause.code)
        : undefined;
    if (code === 'ENOENT') {
      return;
    }
    appLogger
      .wide('storage.delete_failed')
      .error(AppErrors.internal('Failed to remove attachment file', cause))
      .emit('error');
  }
}

export async function deleteStoredFileBestEffort(
  storedName: string,
): Promise<void> {
  try {
    const fullPath = resolveSafeUploadPath(storedName);
    await deleteFilePathBestEffort(fullPath);
  } catch (cause) {
    appLogger
      .wide('storage.delete_failed')
      .error(AppErrors.internal('Failed to resolve attachment file', cause))
      .emit('error');
  }
}
