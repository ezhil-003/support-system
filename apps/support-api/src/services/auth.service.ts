import { randomUUID } from 'node:crypto';
import type {
  LoginRequest,
  LoginResponseData,
  LogoutAllResponseData,
  LogoutResponseData,
  ProfileResponseData,
  PublicUser,
  RegisterRequest,
  RegisterResponseData,
  UserRole,
} from '@support-system/contracts';
import {
  and,
  eq,
  isNull,
  isPgUniqueViolation,
  sessions,
  users,
} from '@support-system/db';
import {
  AppErrors,
  err,
  ok,
  type AppError,
  type Result,
} from '@support-system/result';
import type { AuthenticatedUser } from '@/types/express.d.ts';
import database from '@/utils/db.js';
import {
  runOnce,
  type IdempotencyRequest,
  type Replayable,
} from '@/utils/idempotency.js';
import { signSessionToken } from '@/utils/jwt.js';
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from '@/utils/password.js';

interface UserDtoSource {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
}

export interface SessionClientMetadata {
  userAgent?: string;
  ipAddress?: string;
}

function toPublicUser(user: UserDtoSource): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

function truncateMetadata(
  value: string | undefined,
  maxLength: number,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, maxLength);
}

export const authService = {
  async register(
    input: RegisterRequest,
    idempotency?: IdempotencyRequest,
  ): Promise<Result<Replayable<RegisterResponseData>, AppError>> {
    const email = input.email.trim().toLowerCase();
    // Hashed before the transaction: bcrypt is slow and would hold it open.
    const passwordHash = await hashPassword(input.password);

    // UNIQUE(email) decides concurrent sign-ups. Public registration always
    // creates a customer.
    const result = await database.tx(
      async (tx) =>
        runOnce(tx, idempotency, async () => {
          const [created] = await tx
            .insert(users)
            .values({
              name: input.name.trim(),
              email,
              passwordHash,
              role: 'customer',
            })
            .returning({
              id: users.id,
              name: users.name,
              email: users.email,
              role: users.role,
              createdAt: users.createdAt,
            });
          if (!created) {
            throw AppErrors.internal('Failed to create user record');
          }
          return { user: toPublicUser(created) };
        }),
      'auth.register',
    );

    if (result.isErr() && isPgUniqueViolation(result.error)) {
      return err(
        AppErrors.conflict('An account with this email already exists', {
          resource: 'user',
          field: 'email',
        }),
      );
    }
    return result;
  },

  async login(
    input: LoginRequest,
    metadata: SessionClientMetadata = {},
  ): Promise<Result<LoginResponseData, AppError>> {
    const email = input.email.trim().toLowerCase();

    const lookup = await database.query(
      async (client) =>
        client
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            role: users.role,
            passwordHash: users.passwordHash,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(eq(users.email, email))
          .limit(1),
      'auth.login.find_user',
    );

    if (lookup.isErr()) {
      return lookup;
    }

    const user = lookup.value[0];
    if (!user) {
      await verifyDummyPassword(input.password);
      return err(
        AppErrors.unauthorized(
          'Invalid email or password',
          'invalid_credentials',
        ),
      );
    }

    const validPassword = await verifyPassword(
      input.password,
      user.passwordHash,
    );
    if (!validPassword) {
      return err(
        AppErrors.unauthorized(
          'Invalid email or password',
          'invalid_credentials',
        ),
      );
    }

    const sessionId = randomUUID();
    const signed = signSessionToken({
      userId: user.id,
      role: user.role,
      sessionId,
    });

    const createdSession = await database.tx(async (tx) => {
      await tx.insert(sessions).values({
        id: sessionId,
        userId: user.id,
        tokenHash: signed.tokenHash,
        expiresAt: signed.expiresAt,
        userAgent: truncateMetadata(metadata.userAgent, 512),
        ipAddress: truncateMetadata(metadata.ipAddress, 64),
      });
      return sessionId;
    }, 'auth.login.create_session');

    if (createdSession.isErr()) {
      return createdSession;
    }

    return ok({
      token: signed.token,
      tokenType: 'Bearer' as const,
      expiresIn: signed.expiresInSeconds,
      user: toPublicUser(user),
    });
  },

  getProfile(actor: AuthenticatedUser): Result<ProfileResponseData, AppError> {
    return ok({
      user: toPublicUser(actor),
    });
  },

  async logout(
    actor: AuthenticatedUser,
  ): Promise<Result<LogoutResponseData, AppError>> {
    const now = new Date();

    // Atomic idempotent revocation of the active session.
    const revoked = await database.tx(async (tx) => {
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(sessions.id, actor.sessionId),
            eq(sessions.userId, actor.id),
            isNull(sessions.revokedAt),
          ),
        );
      return true;
    }, 'auth.logout');

    if (revoked.isErr()) {
      return revoked;
    }

    return ok({ revoked: true });
  },

  async logoutAll(
    actor: AuthenticatedUser,
  ): Promise<Result<LogoutAllResponseData, AppError>> {
    const now = new Date();

    const revoked = await database.tx(async (tx) => {
      const rows = await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(and(eq(sessions.userId, actor.id), isNull(sessions.revokedAt)))
        .returning({ id: sessions.id });
      return rows.length;
    }, 'auth.logout_all');

    if (revoked.isErr()) {
      return revoked;
    }

    return ok({ revokedCount: revoked.value });
  },
};
