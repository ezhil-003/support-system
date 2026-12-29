import type { Request } from 'express';
import { AppErrors } from '@support-system/result';
import type { AuthenticatedUser } from '@/types/express.d.ts';

/** For handlers behind `authenticate`, which always sets the user. */
export function currentUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw AppErrors.unauthorized('Authentication required', 'missing_user');
  }
  return req.user;
}
