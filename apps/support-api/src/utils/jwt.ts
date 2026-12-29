import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import {
  USER_ROLES,
  uuidSchema,
  type UserRole,
} from '@support-system/contracts';
import {
  AppErrors,
  err,
  ok,
  type Result,
  type UnauthorizedError,
} from '@support-system/result';
import config from '@/config/environment.js';

const jwtPayloadSchema = z.object({
  sub: uuidSchema,
  role: z.enum(USER_ROLES),
  sid: uuidSchema,
  jti: z.string().min(32).max(128),
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
});

export type SessionTokenPayload = z.infer<typeof jwtPayloadSchema>;

export interface SignedSessionToken {
  token: string;
  tokenSecret: string;
  tokenHash: string;
  expiresInSeconds: number;
  expiresAt: Date;
}

const DURATION_UNITS_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3_600,
  d: 86_400,
};

export function parseDurationToSeconds(duration: string): number {
  const trimmed = duration.trim();
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    if (parsed > 0) return parsed;
  }

  const match = /^(\d+)([smhd])$/i.exec(trimmed);
  if (match) {
    const amount = Number.parseInt(match[1] ?? '0', 10);
    const unit = (match[2] ?? 's').toLowerCase();
    const multiplier = DURATION_UNITS_SECONDS[unit];
    if (amount > 0 && multiplier) {
      return amount * multiplier;
    }
  }

  return 8 * 3_600;
}

export function generateSessionSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function constantTimeHashEquals(
  expectedHex: string,
  actualHex: string,
): boolean {
  const expected = Buffer.from(expectedHex, 'utf8');
  const actual = Buffer.from(actualHex, 'utf8');
  if (expected.length !== actual.length) {
    return false;
  }
  return timingSafeEqual(expected, actual);
}

export function signSessionToken(input: {
  userId: string;
  role: UserRole;
  sessionId: string;
  tokenSecret?: string;
  expiresIn?: string;
}): SignedSessionToken {
  const tokenSecret = input.tokenSecret ?? generateSessionSecret();
  const tokenHash = hashSessionSecret(tokenSecret);
  const expiresInSeconds = parseDurationToSeconds(
    input.expiresIn ?? config.jwt.expiresIn,
  );
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1_000);

  const token = jwt.sign(
    {
      sub: input.userId,
      role: input.role,
      sid: input.sessionId,
      jti: tokenSecret,
    },
    config.jwt.secret,
    {
      algorithm: 'HS256',
      expiresIn: expiresInSeconds,
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    },
  );

  return {
    token,
    tokenSecret,
    tokenHash,
    expiresInSeconds,
    expiresAt,
  };
}

export function verifySessionToken(
  token: string,
): Result<SessionTokenPayload, UnauthorizedError> {
  try {
    const decoded = jwt.verify(token, config.jwt.secret, {
      algorithms: ['HS256'],
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    });

    const parsed = jwtPayloadSchema.safeParse(decoded);
    if (!parsed.success) {
      return err(
        AppErrors.unauthorized('Invalid or expired token', 'malformed_claims'),
      );
    }

    return ok(parsed.data);
  } catch (cause) {
    const reason =
      cause instanceof jwt.TokenExpiredError ? 'expired' : 'invalid_token';
    return err(AppErrors.unauthorized('Invalid or expired token', reason));
  }
}
