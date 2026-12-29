import { Router } from 'express';
import database from '@/utils/db.js';
import { createAgentRouter } from './agent.routes.js';
import { createAiRouter, type AiRouterOptions } from './ai.routes.js';
import { createAuthRouter, type AuthRouterOptions } from './auth.routes.js';
import {
  createAnalyticsRouter,
  createKnowledgeRouter,
} from './insights.routes.js';
import { createTicketRouter } from './ticket.routes.js';

export interface ApiRouterOptions {
  auth?: AuthRouterOptions;
  ai?: AiRouterOptions;
}

export function createApiRouter(options?: ApiRouterOptions): Router {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const dbStatus = database.isConnected()
      ? await database.health().check()
      : undefined;

    const isHealthy = dbStatus === undefined || dbStatus.isOk();

    res.status(isHealthy ? 200 : 503).json({
      status: isHealthy ? 'OK' : 'DEGRADED',
      database: dbStatus
        ? dbStatus.isOk()
          ? { status: 'connected', latencyMs: dbStatus.value.latencyMs }
          : { status: 'error', message: dbStatus.error.message }
        : { status: 'unconfigured' },
      timestamp: new Date().toISOString(),
    });
  });

  router.use('/auth', createAuthRouter(options?.auth));
  router.use('/tickets', createTicketRouter());
  router.use('/agents', createAgentRouter());
  router.use('/ai', createAiRouter(options?.ai));
  router.use('/analytics', createAnalyticsRouter());
  router.use('/knowledge', createKnowledgeRouter());

  return router;
}

const apiRouter: Router = createApiRouter();
export default apiRouter;
