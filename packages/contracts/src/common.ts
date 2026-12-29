import { z } from 'zod';

export const uuidSchema = z.uuid('Must be a valid UUID');

export const idParamSchema = z.strictObject({
  id: uuidSchema,
});

export const isoDateTimeSchema = z.iso.datetime();

export const paginationQuerySchema = z.object({
  page: z.coerce
    .number()
    .int('Page must be an integer')
    .min(1, 'Page must be at least 1')
    .default(1),
  limit: z.coerce
    .number()
    .int('Limit must be an integer')
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit must be at most 100')
    .default(10),
});

export const paginationMetaSchema = z.strictObject({
  page: z.number().int().min(1),
  limit: z.number().int().min(1).max(100),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(1),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type PaginationMeta = z.infer<typeof paginationMetaSchema>;

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(1, 'Idempotency-Key cannot be empty')
  .max(128, 'Idempotency-Key must be at most 128 characters')
  .regex(
    /^[\x21-\x7E]+$/,
    'Idempotency-Key must contain only visible ASCII characters',
  );

export const jsonRequestHeadersSchema = z
  .object({
    'content-type': z
      .string()
      .refine(
        (value) => value.toLowerCase().includes('application/json'),
        'Content-Type header must be application/json',
      ),
    'idempotency-key': idempotencyKeySchema.optional(),
  })
  .loose();

export const authenticatedHeadersSchema = z
  .object({
    authorization: z
      .string()
      .regex(
        /^Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/,
        'Authorization header must be a valid Bearer JWT',
      ),
    'idempotency-key': idempotencyKeySchema.optional(),
  })
  .loose();

export const authenticatedJsonHeadersSchema = authenticatedHeadersSchema.extend(
  {
    'content-type': z
      .string()
      .refine(
        (value) => value.toLowerCase().includes('application/json'),
        'Content-Type header must be application/json',
      ),
  },
);

export const authenticatedTicketCreateHeadersSchema =
  authenticatedHeadersSchema.extend({
    'content-type': z.string().refine((value) => {
      const lower = value.toLowerCase();
      return (
        lower.includes('application/json') ||
        lower.includes('multipart/form-data')
      );
    }, 'Content-Type header must be application/json or multipart/form-data'),
  });

export function successEnvelopeSchema<T extends z.ZodType>(dataSchema: T) {
  return z.strictObject({
    success: z.literal(true),
    data: dataSchema,
  });
}

export function paginatedEnvelopeSchema<T extends z.ZodType>(itemSchema: T) {
  return z.strictObject({
    success: z.literal(true),
    data: z.array(itemSchema),
    meta: paginationMetaSchema,
  });
}
