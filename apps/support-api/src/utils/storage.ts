import { randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import {
  BlobNotFoundError,
  BlobServiceRateLimited,
  del as vercelBlobDel,
  get as vercelBlobGet,
  head as vercelBlobHead,
  put as vercelBlobPut,
} from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import type { BlobAccess } from '@support-system/contracts';
import { AppErrors, isAppError, type AppError } from '@support-system/result';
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

const ALLOWED_EXTENSION_PATTERN = '(?:png|jpg|jpeg|webp|pdf|txt)';
const UUID_PATTERN =
  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export interface StoredBlobMeta {
  pathname: string;
  url: string;
  contentType: string;
  size: number;
}

export interface RetrievedBlob {
  stream: ReadableStream<Uint8Array>;
  contentType: string;
  size: number;
  pathname: string;
}

export interface ClientUploadTokenResult {
  clientToken: string;
  pathname: string;
  access: BlobAccess;
  contentType: string;
  maxBytes: number;
  expiresAt: string;
}

export interface BlobStorage {
  readonly access: BlobAccess;
  put(input: {
    pathname: string;
    body: Buffer;
    contentType: string;
  }): Promise<StoredBlobMeta>;
  head(pathname: string): Promise<StoredBlobMeta | null>;
  get(pathname: string): Promise<RetrievedBlob | null>;
  del(pathnames: string | string[]): Promise<void>;
  createClientUploadToken(input: {
    pathname: string;
    contentType: string;
    maxBytes: number;
    validUntilMs: number;
  }): Promise<ClientUploadTokenResult>;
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
):
  | { ok: true; extension: string; mimeType: string }
  | { ok: false; reason: string } {
  const normalizedMime = mimeType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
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

  return { ok: true, extension: ext, mimeType: normalizedMime };
}

export function buildAttachmentPathname(
  customerId: string,
  extension: string,
): string {
  return `tickets/${customerId}/${randomUUID()}${extension}`;
}

export function isOwnedAttachmentPathname(
  customerId: string,
  pathname: string,
): boolean {
  const escapedId = customerId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `^tickets/${escapedId}/${UUID_PATTERN}\\.${ALLOWED_EXTENSION_PATTERN}$`,
  );
  return pattern.test(pathname);
}

export function isSafeStoredPathname(pathname: string): boolean {
  if (
    pathname.length === 0 ||
    pathname.length > 255 ||
    pathname.startsWith('/') ||
    pathname.includes('..') ||
    pathname.includes('\\') ||
    pathname.includes('://')
  ) {
    return false;
  }

  for (let i = 0; i < pathname.length; i += 1) {
    const code = pathname.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      return false;
    }
  }
  return true;
}

function hasBlobCredentials(): boolean {
  return Boolean(
    config.upload.blobToken ||
    (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID),
  );
}

function mapBlobError(cause: unknown): AppError {
  if (isAppError(cause)) {
    return cause;
  }
  if (cause instanceof BlobServiceRateLimited) {
    return AppErrors.rateLimited(
      'Attachment storage is temporarily rate limited',
      { retryAfterSeconds: cause.retryAfter },
    );
  }
  return AppErrors.externalService(
    'Vercel Blob',
    'Attachment storage request failed',
    { cause },
  );
}

export class VercelBlobStorage implements BlobStorage {
  get access(): BlobAccess {
    return config.upload.blobAccess;
  }

  private getToken(): string | undefined {
    return config.upload.blobToken;
  }

  private ensureConfigured(): void {
    if (!hasBlobCredentials()) {
      throw AppErrors.externalService(
        'Vercel Blob',
        'Attachment storage is not configured',
      );
    }
  }

  async put(input: {
    pathname: string;
    body: Buffer;
    contentType: string;
  }): Promise<StoredBlobMeta> {
    this.ensureConfigured();
    const token = this.getToken();

    try {
      const result = await vercelBlobPut(input.pathname, input.body, {
        access: this.access,
        contentType: input.contentType,
        addRandomSuffix: false,
        allowOverwrite: false,
        ...(token ? { token } : {}),
      });

      return {
        pathname: result.pathname,
        url: result.url,
        contentType: result.contentType,
        size: input.body.byteLength,
      };
    } catch (cause) {
      throw mapBlobError(cause);
    }
  }

  async head(pathname: string): Promise<StoredBlobMeta | null> {
    this.ensureConfigured();
    const token = this.getToken();

    try {
      const result = await vercelBlobHead(
        pathname,
        token ? { token } : undefined,
      );
      return {
        pathname: result.pathname,
        url: result.url,
        contentType: result.contentType,
        size: result.size,
      };
    } catch (cause) {
      if (cause instanceof BlobNotFoundError) {
        return null;
      }
      throw mapBlobError(cause);
    }
  }

  async get(pathname: string): Promise<RetrievedBlob | null> {
    this.ensureConfigured();
    const token = this.getToken();

    try {
      const result = await vercelBlobGet(pathname, {
        access: this.access,
        ...(token ? { token } : {}),
      });

      if (!result || result.statusCode !== 200) {
        return null;
      }

      return {
        stream: result.stream,
        contentType: result.blob.contentType,
        size: result.blob.size,
        pathname: result.blob.pathname,
      };
    } catch (cause) {
      if (cause instanceof BlobNotFoundError) {
        return null;
      }
      throw mapBlobError(cause);
    }
  }

  async del(pathnames: string | string[]): Promise<void> {
    const list = Array.isArray(pathnames) ? pathnames : [pathnames];
    if (list.length === 0) {
      return;
    }

    this.ensureConfigured();
    const token = this.getToken();

    try {
      await vercelBlobDel(list, token ? { token } : undefined);
    } catch (cause) {
      throw mapBlobError(cause);
    }
  }

  async createClientUploadToken(input: {
    pathname: string;
    contentType: string;
    maxBytes: number;
    validUntilMs: number;
  }): Promise<ClientUploadTokenResult> {
    const token = this.getToken();
    if (!token) {
      throw AppErrors.externalService(
        'Vercel Blob',
        'Attachment storage is not configured',
      );
    }

    try {
      const clientToken = await generateClientTokenFromReadWriteToken({
        token,
        pathname: input.pathname,
        allowedContentTypes: [input.contentType],
        maximumSizeInBytes: input.maxBytes,
        addRandomSuffix: false,
        allowOverwrite: false,
        validUntil: input.validUntilMs,
      });

      return {
        clientToken,
        pathname: input.pathname,
        access: this.access,
        contentType: input.contentType,
        maxBytes: input.maxBytes,
        expiresAt: new Date(input.validUntilMs).toISOString(),
      };
    } catch (cause) {
      throw mapBlobError(cause);
    }
  }
}

export class InMemoryBlobStorage implements BlobStorage {
  private readonly store = new Map<
    string,
    { body: Buffer; contentType: string }
  >();

  constructor(public readonly access: BlobAccess = 'private') {}

  async put(input: {
    pathname: string;
    body: Buffer;
    contentType: string;
  }): Promise<StoredBlobMeta> {
    this.store.set(input.pathname, {
      body: Buffer.from(input.body),
      contentType: input.contentType,
    });
    return {
      pathname: input.pathname,
      url: `https://test.blob.vercel-storage.com/${input.pathname}`,
      contentType: input.contentType,
      size: input.body.byteLength,
    };
  }

  async head(pathname: string): Promise<StoredBlobMeta | null> {
    const entry = this.store.get(pathname);
    if (!entry) {
      return null;
    }
    return {
      pathname,
      url: `https://test.blob.vercel-storage.com/${pathname}`,
      contentType: entry.contentType,
      size: entry.body.byteLength,
    };
  }

  async get(pathname: string): Promise<RetrievedBlob | null> {
    const entry = this.store.get(pathname);
    if (!entry) {
      return null;
    }
    const copy = new Uint8Array(entry.body);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(copy);
        controller.close();
      },
    });
    return {
      stream,
      contentType: entry.contentType,
      size: entry.body.byteLength,
      pathname,
    };
  }

  async del(pathnames: string | string[]): Promise<void> {
    const list = Array.isArray(pathnames) ? pathnames : [pathnames];
    for (const pathname of list) {
      this.store.delete(pathname);
    }
  }

  async createClientUploadToken(input: {
    pathname: string;
    contentType: string;
    maxBytes: number;
    validUntilMs: number;
  }): Promise<ClientUploadTokenResult> {
    return {
      clientToken: `test-client-token:${input.pathname}`,
      pathname: input.pathname,
      access: this.access,
      contentType: input.contentType,
      maxBytes: input.maxBytes,
      expiresAt: new Date(input.validUntilMs).toISOString(),
    };
  }

  listPathnames(): string[] {
    return [...this.store.keys()];
  }

  clear(): void {
    this.store.clear();
  }
}

function createDefaultBlobStorage(): BlobStorage {
  if (config.isTest && !config.upload.blobToken) {
    return new InMemoryBlobStorage(config.upload.blobAccess);
  }
  return new VercelBlobStorage();
}

let activeBlobStorage: BlobStorage = createDefaultBlobStorage();

export function getBlobStorage(): BlobStorage {
  return activeBlobStorage;
}

export function setBlobStorage(storage: BlobStorage): void {
  activeBlobStorage = storage;
}

export function resetBlobStorage(): void {
  activeBlobStorage = createDefaultBlobStorage();
}

export async function deleteBlobsBestEffort(
  pathnames: string | string[],
): Promise<void> {
  const list = Array.isArray(pathnames) ? pathnames : [pathnames];
  if (list.length === 0) {
    return;
  }

  try {
    await getBlobStorage().del(list);
  } catch (cause) {
    appLogger
      .wide('storage.delete_failed')
      .error(
        isAppError(cause)
          ? cause
          : AppErrors.internal('Failed to remove attachment blob', cause),
      )
      .emit('error');
  }
}
