import { Router } from 'express';
import {
  attachmentParamsSchema,
  authenticatedJsonHeadersSchema,
  authenticatedTicketCreateHeadersSchema,
  createAttachmentUploadTokenRequestSchema,
  createMessageRequestSchema,
  createTicketRequestSchema,
  idParamSchema,
  listTicketsQuerySchema,
} from '@support-system/contracts';
import { attachmentController } from '@/controllers/attachment.controller.js';
import { insightsController } from '@/controllers/insights.controller.js';
import { messageController } from '@/controllers/message.controller.js';
import { ticketController } from '@/controllers/ticket.controller.js';
import { authenticate } from '@/middlewares/authenticate.js';
import { authorize } from '@/middlewares/authorize.js';
import { idempotency } from '@/middlewares/idempotency.js';
import { optionalTicketAttachment } from '@/middlewares/upload.js';
import { validate } from '@/middlewares/validate.js';

export function createTicketRouter(): Router {
  const router = Router();

  router.use(authenticate);

  // Static routes MUST come before /:id
  router.get('/stats', authorize('agent'), ticketController.stats);

  router.post(
    '/attachments/upload-token',
    authorize('customer'),
    validate({
      headers: authenticatedJsonHeadersSchema,
      body: createAttachmentUploadTokenRequestSchema,
    }),
    attachmentController.createUploadToken,
  );

  router.post(
    '/',
    authorize('customer'),
    validate({ headers: authenticatedTicketCreateHeadersSchema }),
    optionalTicketAttachment,
    validate({ body: createTicketRequestSchema }),
    idempotency({ scopePrefix: 'POST:/api/tickets' }),
    ticketController.create,
  );

  router.get(
    '/',
    validate({ query: listTicketsQuerySchema }),
    ticketController.list,
  );

  router.get('/:id', validate({ params: idParamSchema }), ticketController.get);

  router.put(
    '/:id',
    validate({
      headers: authenticatedJsonHeadersSchema,
      params: idParamSchema,
    }),
    ticketController.update,
  );

  router.delete(
    '/:id',
    validate({ params: idParamSchema }),
    ticketController.remove,
  );

  router.get(
    '/:id/similar',
    authorize('agent'),
    validate({ params: idParamSchema }),
    insightsController.similarTickets,
  );

  router.get(
    '/:id/assignee-suggestions',
    authorize('agent'),
    validate({ params: idParamSchema }),
    insightsController.assigneeSuggestions,
  );

  router.post(
    '/:id/messages',
    validate({
      headers: authenticatedJsonHeadersSchema,
      params: idParamSchema,
      body: createMessageRequestSchema,
    }),
    idempotency({ scopePrefix: 'POST:/api/tickets/:id/messages' }),
    messageController.create,
  );

  router.get(
    '/:id/attachments/:attachmentId',
    validate({ params: attachmentParamsSchema }),
    attachmentController.download,
  );

  return router;
}

const ticketRouter: Router = createTicketRouter();
export default ticketRouter;
