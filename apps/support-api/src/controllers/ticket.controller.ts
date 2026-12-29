import type { Request, Response } from 'express';
import {
  ticketListItemDtoSchema,
  ticketResponseDataSchema,
  ticketStatsResponseDataSchema,
  type CreateTicketRequest,
  type ListTicketsQuery,
} from '@support-system/contracts';
import { AppErrors } from '@support-system/result';
import { aiService } from '@/ai/ai.service.js';
import { Constants } from '@/config/constants.js';
import {
  getValidatedBody,
  getValidatedParams,
  getValidatedQuery,
} from '@/middlewares/validate.js';
import { ticketService } from '@/services/ticket.service.js';
import { runInBackground } from '@/utils/background.js';
import appLogger from '@/utils/logger.js';
import { sendValidated, sendValidatedPaginated } from '@/utils/response.js';
import { unwrapOrThrow } from '@/utils/result.js';

export const ticketController = {
  async create(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const input = getValidatedBody<CreateTicketRequest>(req);
    const file = req.file
      ? {
          originalname: req.file.originalname,
          filename: req.file.filename,
          mimetype: req.file.mimetype,
          size: req.file.size,
          path: req.file.path,
        }
      : undefined;

    const data = unwrapOrThrow(
      await ticketService.create(req.user, input, file),
    );

    appLogger.current().business('ticket', {
      action: 'create',
      ticket_id: data.ticket.id,
      category: data.ticket.category,
      priority: data.ticket.priority,
      has_attachment: Boolean(file),
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.CREATED,
      ticketResponseDataSchema,
      data,
    );

    // Fire-and-forget background AI triage (wrapped so failures can never crash the API).
    runInBackground('ai.classify_ticket', () =>
      aiService.classifyTicketInBackground(
        data.ticket.id,
        data.ticket.subject,
        data.ticket.description,
      ),
    );
  },

  async list(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const query = getValidatedQuery<ListTicketsQuery>(req);
    const { items, meta } = unwrapOrThrow(
      await ticketService.list(req.user, query),
    );

    appLogger.current().business('ticket', {
      action: 'list',
      count: items.length,
      total: meta.total,
      page: meta.page,
    });

    sendValidatedPaginated(
      res,
      Constants.HTTP_STATUS.OK,
      ticketListItemDtoSchema,
      items,
      meta,
    );
  },

  async stats(_req: Request, res: Response): Promise<void> {
    const data = unwrapOrThrow(await ticketService.stats());

    appLogger.current().business('ticket', {
      action: 'stats',
      total: data.total,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      ticketStatsResponseDataSchema,
      data,
    );
  },

  async get(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const { id: ticketId } = getValidatedParams<{ id: string }>(req);
    const data = unwrapOrThrow(await ticketService.getById(req.user, ticketId));

    appLogger.current().business('ticket', {
      action: 'get',
      ticket_id: ticketId,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      ticketResponseDataSchema,
      data,
    );
  },

  async update(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const { id: ticketId } = getValidatedParams<{ id: string }>(req);
    const data = unwrapOrThrow(
      await ticketService.update(req.user, ticketId, req.body),
    );

    appLogger.current().business('ticket', {
      action: 'update',
      ticket_id: ticketId,
      status: data.ticket.status,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.OK,
      ticketResponseDataSchema,
      data,
    );
  },

  async remove(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const { id: ticketId } = getValidatedParams<{ id: string }>(req);
    unwrapOrThrow(await ticketService.remove(req.user, ticketId));

    appLogger.current().business('ticket', {
      action: 'delete',
      ticket_id: ticketId,
    });

    res.status(Constants.HTTP_STATUS.NO_CONTENT).send();
  },
};
