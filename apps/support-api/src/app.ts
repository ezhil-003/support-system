import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';

import config from '@/config/environment.js';
import appLogger from '@/utils/logger.js';
import errorHandler from '@/middlewares/errorHandler.js';
import { notFoundHandler } from '@/middlewares/notFoundHandler.js';
import { createGlobalLimiter } from '@/middlewares/rateLimiters.js';
import { createApiRouter, type ApiRouterOptions } from '@/routes/index.js';

export interface CreateAppOptions {
  port?: number;
  host?: string;
  rateLimit?: {
    globalMax?: number;
    globalWindowMs?: number;
    authMax?: number;
    authWindowMs?: number;
  };
  apiRouterOptions?: ApiRouterOptions;
}

export function createApp(options?: CreateAppOptions): Express {
  const instance: Express = express();

  // Application settings
  instance.disable('x-powered-by');
  instance.set('port', options?.port ?? config.port);
  instance.set('host', options?.host ?? config.host);
  instance.set('trust proxy', config.isProduction ? 1 : false);
  instance.set('shuttingDown', false);

  // Wide-event structured logging (captures all requests including errors)
  instance.use(appLogger.middleware());

  // Security & Performance
  instance.use(helmet());
  instance.use(compression());

  // Before anything that can answer by itself, so a browser can read a 429 or 503.
  instance.use(
    cors({
      origin: config.clientUrl,
      credentials: true,
      exposedHeaders: ['x-request-id', 'retry-after', 'idempotency-replayed'],
    }),
  );

  // Reject new requests while draining during graceful shutdown
  instance.use((_req, res, next) => {
    if (instance.get('shuttingDown') === true) {
      res.setHeader('Connection', 'close');
      res.status(503).json({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Server is shutting down',
        },
      });
      return;
    }
    next();
  });

  instance.use(
    createGlobalLimiter({
      max: options?.rateLimit?.globalMax,
      windowMs: options?.rateLimit?.globalWindowMs,
    }),
  );

  // Body parsing (multipart is parsed by the ticket upload middleware)
  instance.use(express.json({ limit: '100kb' }));
  instance.use(express.urlencoded({ extended: true, limit: '100kb' }));

  // Routes
  instance.use(
    '/api',
    createApiRouter({
      ...options?.apiRouterOptions,
      auth: {
        ...options?.apiRouterOptions?.auth,
        authRateLimitMax:
          options?.rateLimit?.authMax ??
          options?.apiRouterOptions?.auth?.authRateLimitMax,
        authRateLimitWindowMs:
          options?.rateLimit?.authWindowMs ??
          options?.apiRouterOptions?.auth?.authRateLimitWindowMs,
      },
    }),
  );

  // Error Handling
  instance.use(notFoundHandler);
  instance.use(errorHandler);

  return instance;
}

export const app: Express = createApp();

export default app;
