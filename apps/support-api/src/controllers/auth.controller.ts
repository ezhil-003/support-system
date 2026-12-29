import type { Request, Response } from 'express';
import {
  loginResponseDataSchema,
  logoutAllResponseDataSchema,
  logoutResponseDataSchema,
  profileResponseDataSchema,
  registerResponseDataSchema,
  type LoginRequest,
  type RegisterRequest,
} from '@support-system/contracts';
import { AppErrors } from '@support-system/result';
import { Constants } from '@/config/constants.js';
import { getValidatedBody } from '@/middlewares/validate.js';
import { authService } from '@/services/auth.service.js';
import appLogger from '@/utils/logger.js';
import { sendValidated } from '@/utils/response.js';
import { unwrapOrThrow } from '@/utils/result.js';

export const authController = {
  async register(req: Request, res: Response): Promise<void> {
    const input = getValidatedBody<RegisterRequest>(req);
    const data = unwrapOrThrow(await authService.register(input));

    appLogger.current().business('auth', {
      action: 'register',
      user_id: data.user.id,
      role: data.user.role,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.CREATED,
      registerResponseDataSchema,
      data,
    );
  },

  async login(req: Request, res: Response): Promise<void> {
    const input = getValidatedBody<LoginRequest>(req);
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
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const data = unwrapOrThrow(authService.getProfile(req.user));

    appLogger.current().business('auth', {
      action: 'profile',
      user_id: req.user.id,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      profileResponseDataSchema,
      data,
    );
  },

  async logout(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const data = unwrapOrThrow(await authService.logout(req.user));

    appLogger.current().business('auth', {
      action: 'logout',
      user_id: req.user.id,
      session_id: req.user.sessionId,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      logoutResponseDataSchema,
      data,
    );
  },

  async logoutAll(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const data = unwrapOrThrow(await authService.logoutAll(req.user));

    appLogger.current().business('auth', {
      action: 'logout_all',
      user_id: req.user.id,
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
