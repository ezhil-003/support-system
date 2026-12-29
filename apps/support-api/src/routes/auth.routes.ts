import { Router } from 'express';
import {
  jsonRequestHeadersSchema,
  loginRequestSchema,
  registerRequestSchema,
} from '@support-system/contracts';
import { authController } from '@/controllers/auth.controller.js';
import { authenticate } from '@/middlewares/authenticate.js';
import { idempotency } from '@/middlewares/idempotency.js';
import { createAuthLimiter } from '@/middlewares/rateLimiters.js';
import { validate } from '@/middlewares/validate.js';

export interface AuthRouterOptions {
  authRateLimitMax?: number;
  authRateLimitWindowMs?: number;
}

export function createAuthRouter(options?: AuthRouterOptions): Router {
  const router = Router();
  const limiter = createAuthLimiter({
    max: options?.authRateLimitMax,
    windowMs: options?.authRateLimitWindowMs,
  });

  router.post(
    '/register',
    limiter,
    validate({
      headers: jsonRequestHeadersSchema,
      body: registerRequestSchema,
    }),
    idempotency({ scopePrefix: 'POST:/api/auth/register' }),
    authController.register,
  );

  router.post(
    '/login',
    limiter,
    validate({
      headers: jsonRequestHeadersSchema,
      body: loginRequestSchema,
    }),
    authController.login,
  );

  router.get('/profile', authenticate, authController.profile);

  router.post('/logout', authenticate, authController.logout);

  router.post('/logout-all', authenticate, authController.logoutAll);

  return router;
}

const authRouter: Router = createAuthRouter();
export default authRouter;
