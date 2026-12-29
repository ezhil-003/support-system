import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull, sessions, users } from '@support-system/db';
import { AppErrors } from '@support-system/result';
import database from '@/utils/db.js';
import {
  constantTimeHashEquals,
  hashSessionSecret,
  verifySessionToken,
} from '@/utils/jwt.js';
import appLogger from '@/utils/logger.js';

const BEARER_JWT_REGEX =
  /^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/;

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || authHeader.trim().length === 0) {
    throw AppErrors.unauthorized('Authentication required', 'missing_token');
  }

  const match = BEARER_JWT_REGEX.exec(authHeader.trim());
  const token = match?.[1];
  if (!token) {
    throw AppErrors.unauthorized('Invalid or expired token', 'invalid_token');
  }

  const verified = verifySessionToken(token);
  if (verified.isErr()) {
    throw verified.error;
  }

  const claims = verified.value;
  const presentedTokenHash = hashSessionSecret(claims.jti);
  const now = new Date();

  // Single JOIN query validates the active DB session and hydrates the full
  // public user onto req.user so downstream controllers need no extra DB lookup.
  const lookup = await database.query(
    async (client) =>
      client
        .select({
          sessionId: sessions.id,
          tokenHash: sessions.tokenHash,
          userId: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          createdAt: users.createdAt,
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(
          and(
            eq(sessions.id, claims.sid),
            eq(sessions.userId, claims.sub),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
          ),
        )
        .limit(1),
    'auth.authenticate.session',
  );

  if (lookup.isErr()) {
    throw lookup.error;
  }

  const row = lookup.value[0];
  if (!row || !constantTimeHashEquals(row.tokenHash, presentedTokenHash)) {
    throw AppErrors.unauthorized(
      'Invalid or expired token',
      'session_not_active',
    );
  }

  req.user = {
    id: row.userId,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.createdAt,
    sessionId: row.sessionId,
  };

  appLogger.current().user({ id: row.userId, role: row.role });

  next();
}
