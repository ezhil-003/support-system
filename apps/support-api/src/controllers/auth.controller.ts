import type { Request, Response } from 'express';
import {
  loginRequestSchema,
  registerRequestSchema,
  loginResponseDataSchema,
  logoutAllResponseDataSchema,
  logoutResponseDataSchema,
  profileResponseDataSchema,
  registerResponseDataSchema,
} from '@support-system/contracts';
import { Constants } from '@/config/constants.js';
import { validated } from '@/middlewares/validate.js';
import { authService } from '@/services/auth.service.js';
import appLogger from '@/utils/logger.js';
import { sendCreated, sendValidated } from '@/utils/response.js';
import { currentUser } from '@/utils/current-user.js';
import { unwrapOrThrow } from '@/utils/result.js';

export const authController = {
  async register(req: Request, res: Response): Promise<void> {
    const input = validated(req, registerRequestSchema);
    const result = unwrapOrThrow(
      await authService.register(input, req.idempotency),
    );
    const { user } = result.data;

    appLogger.current().business('auth', {
      action: 'register',
      user_id: user.id,
      role: user.role,
    });

    sendCreated(res, registerResponseDataSchema, result);
  },

  async login(req: Request, res: Response): Promise<void> {
    const input = validated(req, loginRequestSchema);
    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent']
        : undefined;
    const ipAddress = req.ip;

    const data = unwrapOrThrow(
      await authService.login(input, { userAgent, ipAddress }),
    );

    appLogger.current().business('auth', {
      action: 'login',
      user_id: data.user.id,
      role: data.user.role,
    });

    sendValidated(res, Constants.HTTP_STATUS.OK, loginResponseDataSchema, data);
  },

  profile(req: Request, res: Response): void {
    const user = currentUser(req);
    const data = unwrapOrThrow(authService.getProfile(user));

    appLogger.current().business('auth', {
      action: 'profile',
      user_id: user.id,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      profileResponseDataSchema,
      data,
    );
  },

  async logout(req: Request, res: Response): Promise<void> {
    const user = currentUser(req);
    const data = unwrapOrThrow(await authService.logout(user));

    appLogger.current().business('auth', {
      action: 'logout',
      user_id: user.id,
      session_id: user.sessionId,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      logoutResponseDataSchema,
      data,
    );
  },

  async logoutAll(req: Request, res: Response): Promise<void> {
    const user = currentUser(req);
    const data = unwrapOrThrow(await authService.logoutAll(user));

    appLogger.current().business('auth', {
      action: 'logout_all',
      user_id: user.id,
      revoked_count: data.revokedCount,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      logoutAllResponseDataSchema,
      data,
    );
  },
};
