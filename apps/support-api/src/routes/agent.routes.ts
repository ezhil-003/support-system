import { Router } from 'express';
import { agentController } from '@/controllers/agent.controller.js';
import { authenticate } from '@/middlewares/authenticate.js';
import { authorize } from '@/middlewares/authorize.js';

export function createAgentRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get('/', authorize('agent'), agentController.list);

  return router;
}

const agentRouter: Router = createAgentRouter();
export default agentRouter;
