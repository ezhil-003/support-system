import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { AppErrors } from '@support-system/result';

interface ValidationSchemas {
  headers?: z.ZodType;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
}

const SOURCES = ['headers', 'params', 'query', 'body'] as const;

/** Body issues are named by field alone, because forms map them to inputs. */
function issuePath(
  source: (typeof SOURCES)[number],
  path: ReadonlyArray<PropertyKey>,
): string {
  const parts = path.map(String);
  if (source !== 'body') parts.unshift(source);
  return parts.join('.') || 'request';
}

/**
 * Checks each part of the request against its schema. Handlers read the parsed
 * value back with `validated(req, schema)`.
 */
export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const results = new Map(req.validated);
    const issues: Array<{ path: string; message: string }> = [];

    for (const source of SOURCES) {
      const schema = schemas[source];
      if (!schema) continue;
      const parsed = schema.safeParse(req[source]);
      if (parsed.success) {
        results.set(schema, parsed.data);
        if (source === 'body') req.body = parsed.data;
      } else {
        issues.push(
          ...parsed.error.issues.map(({ path, message }) => ({
            path: issuePath(source, path),
            message,
          })),
        );
      }
    }

    if (issues.length > 0) {
      next(AppErrors.validation('Validation failed', { issues }));
      return;
    }
    req.validated = results;
    next();
  };
}

/**
 * The value this route validated with this exact schema, typed by it. Asking
 * for a schema the route never checked fails instead of trusting a type.
 */
export function validated<TSchema extends z.ZodType>(
  req: Request,
  schema: TSchema,
): z.output<TSchema> {
  if (!req.validated?.has(schema)) {
    throw AppErrors.internal('Route handler read a schema it did not validate');
  }
  return req.validated.get(schema) as z.output<TSchema>;
}
