import type { Request, Response } from 'express';
import {
  createTicketRequestSchema,
  idParamSchema,
  listTicketsQuerySchema,
  ticketListItemDtoSchema,
  ticketResponseDataSchema,
  ticketStatsResponseDataSchema,
} from '@support-system/contracts';
import { aiJobRunner } from '@/ai/jobs.js';
import { Constants } from '@/config/constants.js';
import { validated } from '@/middlewares/validate.js';
import { ticketService } from '@/services/ticket.service.js';
import appLogger from '@/utils/logger.js';
import {
  sendCreated,
  sendValidated,
  sendValidatedPaginated,
} from '@/utils/response.js';
import { currentUser } from '@/utils/current-user.js';
import { unwrapOrThrow } from '@/utils/result.js';

export const ticketController = {
  async create(req: Request, res: Response): Promise<void> {
    const user = currentUser(req);
    const input = validated(req, createTicketRequestSchema);
    const uploadedFile = req.uploadedAttachment;

    const result = unwrapOrThrow(
      await ticketService.create(user, input, uploadedFile, req.idempotency),
    );
    const { ticket } = result.data;

    appLogger.current().business('ticket', {
      action: 'create',
      ticket_id: ticket.id,
      category: ticket.category,
      priority: ticket.priority,
      has_attachment: Boolean(uploadedFile || input.attachment),
    });

    sendCreated(res, ticketResponseDataSchema, result);

    // The job is already saved; this only starts it now instead of next sweep.
    aiJobRunner.wake();
  },

  async list(req: Request, res: Response): Promise<void> {
    const user = currentUser(req);
    const query = validated(req, listTicketsQuerySchema);
    const { items, meta } = unwrapOrThrow(
      await ticketService.list(user, query),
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
    const user = currentUser(req);
    const { id: ticketId } = validated(req, idParamSchema);
    const data = unwrapOrThrow(await ticketService.getById(user, ticketId));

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
    const user = currentUser(req);
    const { id: ticketId } = validated(req, idParamSchema);
    const data = unwrapOrThrow(
      await ticketService.update(user, ticketId, req.body),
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
    const user = currentUser(req);
    const { id: ticketId } = validated(req, idParamSchema);
    unwrapOrThrow(await ticketService.remove(user, ticketId));

    appLogger.current().business('ticket', {
      action: 'delete',
      ticket_id: ticketId,
    });

    res.status(Constants.HTTP_STATUS.NO_CONTENT).send();
  },
};
