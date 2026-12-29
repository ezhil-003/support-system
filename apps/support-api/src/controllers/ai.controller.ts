import type { Request, Response } from 'express';
import {
  chatRequestSchema,
  classifyTicketRequestSchema,
  generateResponseRequestSchema,
  chatResponseDataSchema,
  classifyTicketResponseDataSchema,
  generateResponseDataSchema,
  summarizeTicketRequestSchema,
  summarizeTicketResponseDataSchema,
} from '@support-system/contracts';
import type { AiService, AiStage } from '@/ai/ai.service.js';
import aiServiceSingleton from '@/ai/ai.service.js';
import { Constants } from '@/config/constants.js';
import { validated } from '@/middlewares/validate.js';
import { sendValidated } from '@/utils/response.js';
import { sendProgress, wantsEventStream } from '@/utils/sse.js';
import { currentUser } from '@/utils/current-user.js';
import { unwrapOrThrow } from '@/utils/result.js';

/** Stops paying for an answer once the browser has closed the connection. */
function whenClientLeaves(res: Response): AbortSignal {
  const controller = new AbortController();
  res.once('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  return controller.signal;
}

export function createAiController(service: AiService = aiServiceSingleton) {
  return {
    async classifyTicket(req: Request, res: Response): Promise<void> {
      const user = currentUser(req);
      const input = validated(req, classifyTicketRequestSchema);
      const data = unwrapOrThrow(await service.classifyTicket(user, input));

      sendValidated(
        res,
        Constants.HTTP_STATUS.OK,
        classifyTicketResponseDataSchema,
        data,
      );
    },

    async generateResponse(req: Request, res: Response): Promise<void> {
      const user = currentUser(req);
      const input = validated(req, generateResponseRequestSchema);
      const signal = whenClientLeaves(res);
      const run = (onStage?: (stage: AiStage) => void) =>
        service.generateResponse(input, { actor: user, signal, onStage });

      if (wantsEventStream(req)) {
        await sendProgress(res, generateResponseDataSchema, run);
        return;
      }
      sendValidated(
        res,
        Constants.HTTP_STATUS.OK,
        generateResponseDataSchema,
        unwrapOrThrow(await run()),
      );
    },

    async summarizeTicket(req: Request, res: Response): Promise<void> {
      const user = currentUser(req);
      const input = validated(req, summarizeTicketRequestSchema);
      const data = unwrapOrThrow(await service.summarizeTicket(user, input));

      sendValidated(
        res,
        Constants.HTTP_STATUS.OK,
        summarizeTicketResponseDataSchema,
        data,
      );
    },

    async chat(req: Request, res: Response): Promise<void> {
      const user = currentUser(req);
      const input = validated(req, chatRequestSchema);
      const signal = whenClientLeaves(res);
      const run = (onStage?: (stage: AiStage) => void) =>
        service.answerQuestion(input, { actor: user, signal, onStage });

      if (wantsEventStream(req)) {
        await sendProgress(res, chatResponseDataSchema, run);
        return;
      }
      sendValidated(
        res,
        Constants.HTTP_STATUS.OK,
        chatResponseDataSchema,
        unwrapOrThrow(await run()),
      );
    },
  };
}

export const aiController = createAiController();
