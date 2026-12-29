import 'express';
import type { UserRole } from '@support-system/contracts';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
  sessionId: string;
}

export interface ValidatedRequestData {
  headers?: unknown;
  params?: unknown;
  query?: unknown;
  body?: unknown;
}

declare module 'express' {
  export interface Request {
    user?: AuthenticatedUser;
    validated?: ValidatedRequestData;
  }
}
