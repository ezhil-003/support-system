import { Router } from 'express';
import { helpSuggestionsQuerySchema } from '@support-system/contracts';
import { insightsController } from '@/controllers/insights.controller.js';
import { authenticate } from '@/middlewares/authenticate.js';
import { authorize } from '@/middlewares/authorize.js';
import { validate } from '@/middlewares/validate.js';

export function createAnalyticsRouter(): Router {
  const router = Router();
  router.use(authenticate, authorize('agent'));
  router.get('/tickets', insightsController.ticketAnalytics);
  router.get('/ai', insightsController.aiAnalytics);
  return router;
}

export function createKnowledgeRouter(): Router {
  const router = Router();
  router.use(authenticate);
  router.get(
    '/suggestions',
    validate({ query: helpSuggestionsQuerySchema }),
    insightsController.helpSuggestions,
  );
  return router;
}
