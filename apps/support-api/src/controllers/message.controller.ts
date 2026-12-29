import type { Request, Response } from 'express';
import {
  createMessageResponseDataSchema,
  type CreateMessageRequest,
} from '@support-system/contracts';
import { AppErrors } from '@support-system/result';
import { Constants } from '@/config/constants.js';
import {
  getValidatedBody,
  getValidatedParams,
} from '@/middlewares/validate.js';
import { messageService } from '@/services/message.service.js';
import appLogger from '@/utils/logger.js';
import { sendValidated } from '@/utils/response.js';
import { unwrapOrThrow } from '@/utils/result.js';

export const messageController = {
  async create(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    const { id: ticketId } = getValidatedParams<{ id: string }>(req);
    const input = getValidatedBody<CreateMessageRequest>(req);

    const data = unwrapOrThrow(
      await messageService.create(req.user, ticketId, input),
    );

    appLogger.current().business('message', {
      action: 'create',
      ticket_id: ticketId,
      message_id: data.message.id,
      is_internal: req.user.role === 'agent' ? input.isInternal : false,
    });

    sendValidated(
      res,
      Constants.HTTP_STATUS.CREATED,
      createMessageResponseDataSchema,
      data,
    );
  },
};
