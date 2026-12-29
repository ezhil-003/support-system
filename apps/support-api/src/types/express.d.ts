import type { z } from 'zod';
import type { UserRole } from '@support-system/contracts';
import type { IdempotencyRequest } from '@/utils/idempotency.js';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
  sessionId: string;
}

/** A multipart file already read into memory and type-checked. */
export interface UploadedAttachment {
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  buffer: Buffer;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      /** Parsed input by the schema that checked it; read with `validated()`. */
      validated?: ReadonlyMap<z.ZodType, unknown>;
      idempotency?: IdempotencyRequest;
      uploadedAttachment?: UploadedAttachment;
    }
  }
}
