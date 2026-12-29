import type { Request, Response } from 'express';
import {
  createMessageRequestSchema,
  idParamSchema,
  createMessageResponseDataSchema,
} from '@support-system/contracts';
import { validated } from '@/middlewares/validate.js';
import { messageService } from '@/services/message.service.js';
import appLogger from '@/utils/logger.js';
import { sendCreated } from '@/utils/response.js';
import { currentUser } from '@/utils/current-user.js';
import { unwrapOrThrow } from '@/utils/result.js';

export const messageController = {
  async create(req: Request, res: Response): Promise<void> {
    const user = currentUser(req);
    const { id: ticketId } = validated(req, idParamSchema);
    const input = validated(req, createMessageRequestSchema);

    const result = unwrapOrThrow(
      await messageService.create(user, ticketId, input, req.idempotency),
    );

    appLogger.current().business('message', {
      action: 'create',
      ticket_id: ticketId,
      message_id: result.data.message.id,
      is_internal: user.role === 'agent' ? input.isInternal : false,
    });

    sendCreated(res, createMessageResponseDataSchema, result);
  },
};
