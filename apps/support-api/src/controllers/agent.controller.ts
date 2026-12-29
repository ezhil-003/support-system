import type { Request, Response } from 'express';
import { agentsListResponseDataSchema } from '@support-system/contracts';
import { Constants } from '@/config/constants.js';
import { agentService } from '@/services/agent.service.js';
import appLogger from '@/utils/logger.js';
import { sendValidated } from '@/utils/response.js';
import { unwrapOrThrow } from '@/utils/result.js';

export const agentController = {
  async list(_req: Request, res: Response): Promise<void> {
    const agents = unwrapOrThrow(await agentService.list());

    appLogger.current().business('agents', {
      action: 'list',
      count: agents.length,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      agentsListResponseDataSchema,
      agents,
    );
  },
};
