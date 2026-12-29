import type { Request, Response } from 'express';
import {
  aiAnalyticsResponseDataSchema,
  assigneeSuggestionsResponseDataSchema,
  helpSuggestionsQuerySchema,
  helpSuggestionsResponseDataSchema,
  idParamSchema,
  similarTicketsResponseDataSchema,
  ticketAnalyticsResponseDataSchema,
} from '@support-system/contracts';
import { Constants } from '@/config/constants.js';
import knowledgeService from '@/knowledge/knowledge.service.js';
import { validated } from '@/middlewares/validate.js';
import { insightsService } from '@/services/insights.service.js';
import { sendValidated } from '@/utils/response.js';
import { unwrapOrThrow } from '@/utils/result.js';

const OK = Constants.HTTP_STATUS.OK;

export const insightsController = {
  async similarTickets(req: Request, res: Response): Promise<void> {
    const { id } = validated(req, idParamSchema);
    const data = unwrapOrThrow(await insightsService.similarTickets(id));
    sendValidated(res, OK, similarTicketsResponseDataSchema, data);
  },

  async assigneeSuggestions(req: Request, res: Response): Promise<void> {
    const { id } = validated(req, idParamSchema);
    const data = unwrapOrThrow(await insightsService.assigneeSuggestions(id));
    sendValidated(res, OK, assigneeSuggestionsResponseDataSchema, data);
  },

  async ticketAnalytics(_req: Request, res: Response): Promise<void> {
    const data = unwrapOrThrow(await insightsService.ticketAnalytics());
    sendValidated(res, OK, ticketAnalyticsResponseDataSchema, data);
  },

  async aiAnalytics(_req: Request, res: Response): Promise<void> {
    const data = unwrapOrThrow(await insightsService.aiAnalytics());
    sendValidated(res, OK, aiAnalyticsResponseDataSchema, data);
  },

  /** Articles to read before raising a ticket. No model is involved. */
  async helpSuggestions(req: Request, res: Response): Promise<void> {
    const { q } = validated(req, helpSuggestionsQuerySchema);
    const found = unwrapOrThrow(await knowledgeService.search(q, 3));
    sendValidated(
      res,
      OK,
      helpSuggestionsResponseDataSchema,
      (found ?? []).map(({ id, title, description, body }) => ({
        id,
        title,
        description,
        body: body.slice(0, 5000),
      })),
    );
  },
};
