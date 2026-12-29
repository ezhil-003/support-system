import type { NextFunction, Request, Response } from 'express';
import {
  rateLimit,
  type RateLimitInfo,
  type RateLimitRequestHandler,
} from 'express-rate-limit';
import { AppErrors } from '@support-system/result';
import { Constants } from '@/config/constants.js';
import config from '@/config/environment.js';

function createRateLimitHandler(windowMs: number) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const { rateLimit: info } = req as { rateLimit?: RateLimitInfo };
    const resetMs = info?.resetTime
      ? info.resetTime.getTime() - Date.now()
      : windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil(resetMs / 1000));
    next(
      AppErrors.rateLimited('Too many requests, please try again later', {
        retryAfterSeconds,
      }),
    );
  };
}

export function createGlobalLimiter(options?: {
  windowMs?: number;
  max?: number;
}): RateLimitRequestHandler {
  const windowMs = options?.windowMs ?? Constants.RATE_LIMIT.GLOBAL_WINDOW_MS;
  const max = options?.max ?? Constants.RATE_LIMIT.GLOBAL_MAX;

  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/api/health',
    handler: createRateLimitHandler(windowMs),
  });
}

export function createAuthLimiter(options?: {
  windowMs?: number;
  max?: number;
}): RateLimitRequestHandler {
  const windowMs = options?.windowMs ?? Constants.RATE_LIMIT.AUTH_WINDOW_MS;
  const max = options?.max ?? Constants.RATE_LIMIT.AUTH_MAX;

  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: createRateLimitHandler(windowMs),
  });
}

export function createAiLimiter(): RateLimitRequestHandler {
  const windowMs = config.ai.rateLimitWindowMs;
  const max = config.ai.rateLimitMax;

  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.id ?? 'anonymous',
    handler: createRateLimitHandler(windowMs),
  });
}

export const authLimiter: RateLimitRequestHandler = createAuthLimiter();
export const aiLimiter: RateLimitRequestHandler = createAiLimiter();
