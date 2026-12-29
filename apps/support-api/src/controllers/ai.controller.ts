import type { Request, Response } from 'express';
import {
  chatResponseDataSchema,
  classifyTicketResponseDataSchema,
  generateResponseDataSchema,
  type ChatRequest,
  type ClassifyTicketRequest,
  type GenerateResponseRequest,
} from '@support-system/contracts';
import { AppErrors } from '@support-system/result';
import type { AiService } from '@/ai/ai.service.js';
import aiServiceSingleton from '@/ai/ai.service.js';
import { Constants } from '@/config/constants.js';
import { getValidatedBody } from '@/middlewares/validate.js';
import { sendValidated } from '@/utils/response.js';
import { unwrapOrThrow } from '@/utils/result.js';

export function createAiController(service: AiService = aiServiceSingleton) {
  return {
    async classifyTicket(req: Request, res: Response): Promise<void> {
      if (!req.user) {
        throw AppErrors.unauthorized('Authentication required', 'missing_user');
      }

      const input = getValidatedBody<ClassifyTicketRequest>(req);
      const data = unwrapOrThrow(await service.classifyTicket(req.user, input));

      sendValidated(
        res,
        Constants.HTTP_STATUS.OK,
        classifyTicketResponseDataSchema,
        data,
      );
    },

    async generateResponse(req: Request, res: Response): Promise<void> {
      if (!req.user) {
        throw AppErrors.unauthorized('Authentication required', 'missing_user');
      }

      const input = getValidatedBody<GenerateResponseRequest>(req);
      const data = unwrapOrThrow(await service.generateResponse(input));

      sendValidated(
        res,
        Constants.HTTP_STATUS.OK,
        generateResponseDataSchema,
        data,
      );
    },

    async chat(req: Request, res: Response): Promise<void> {
      if (!req.user) {
        throw AppErrors.unauthorized('Authentication required', 'missing_user');
      }

      const input = getValidatedBody<ChatRequest>(req);
      const data = unwrapOrThrow(await service.answerQuestion(input));

      sendValidated(
        res,
        Constants.HTTP_STATUS.OK,
        chatResponseDataSchema,
        data,
      );
    },
  };
}

export const aiController = createAiController();
