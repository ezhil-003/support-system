import { Router } from 'express';
import {
  authenticatedJsonHeadersSchema,
  chatRequestSchema,
  classifyTicketRequestSchema,
  generateResponseRequestSchema,
} from '@support-system/contracts';
import type { AiService } from '@/ai/ai.service.js';
import { createAiController } from '@/controllers/ai.controller.js';
import { authenticate } from '@/middlewares/authenticate.js';
import { authorize } from '@/middlewares/authorize.js';
import { createAiLimiter } from '@/middlewares/rateLimiters.js';
import { validate } from '@/middlewares/validate.js';

export interface AiRouterOptions {
  aiService?: AiService;
}

export function createAiRouter(options?: AiRouterOptions): Router {
  const router = Router();
  const controller = createAiController(options?.aiService);

  // Per-user AI limiter runs AFTER authenticate so it keys on req.user.id.
  router.use(authenticate, createAiLimiter());

  router.post(
    '/classify-ticket',
    validate({
      headers: authenticatedJsonHeadersSchema,
      body: classifyTicketRequestSchema,
    }),
    controller.classifyTicket,
  );

  router.post(
    '/generate-response',
    authorize('agent'),
    validate({
      headers: authenticatedJsonHeadersSchema,
      body: generateResponseRequestSchema,
    }),
    controller.generateResponse,
  );

  router.post(
    '/chat',
    validate({
      headers: authenticatedJsonHeadersSchema,
      body: chatRequestSchema,
    }),
    controller.chat,
  );

  return router;
}

const aiRouter: Router = createAiRouter();
export default aiRouter;
