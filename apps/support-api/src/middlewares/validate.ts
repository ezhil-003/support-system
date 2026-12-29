import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { AppErrors } from '@support-system/result';

export interface ValidationSchemas<
  THeaders extends z.ZodType | undefined = undefined,
  TParams extends z.ZodType | undefined = undefined,
  TQuery extends z.ZodType | undefined = undefined,
  TBody extends z.ZodType | undefined = undefined,
> {
  headers?: THeaders;
  params?: TParams;
  query?: TQuery;
  body?: TBody;
}

interface ValidationIssue {
  path: string;
  message: string;
}

function formatZodIssues(
  issues: ReadonlyArray<z.core.$ZodIssue>,
  prefix?: string,
): ValidationIssue[] {
  return issues.map((issue) => {
    const rawPath = issue.path.map(String).join('.');
    const path = prefix ? (rawPath ? `${prefix}.${rawPath}` : prefix) : rawPath;
    return {
      path: path || 'request',
      message: issue.message,
    };
  });
}

export function validate<
  THeaders extends z.ZodType | undefined = undefined,
  TParams extends z.ZodType | undefined = undefined,
  TQuery extends z.ZodType | undefined = undefined,
  TBody extends z.ZodType | undefined = undefined,
>(schemas: ValidationSchemas<THeaders, TParams, TQuery, TBody>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const issues: ValidationIssue[] = [];
    const validated: NonNullable<Request['validated']> = {
      ...req.validated,
    };

    if (schemas.headers) {
      const parsed = schemas.headers.safeParse(req.headers);
      if (!parsed.success) {
        issues.push(...formatZodIssues(parsed.error.issues, 'headers'));
      } else {
        validated.headers = parsed.data;
      }
    }

    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        issues.push(...formatZodIssues(parsed.error.issues, 'params'));
      } else {
        validated.params = parsed.data;
      }
    }

    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        issues.push(...formatZodIssues(parsed.error.issues, 'query'));
      } else {
        validated.query = parsed.data;
      }
    }

    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) {
        issues.push(...formatZodIssues(parsed.error.issues));
      } else {
        validated.body = parsed.data;
        req.body = parsed.data;
      }
    }

    if (issues.length > 0) {
      next(AppErrors.validation('Validation failed', { issues }));
      return;
    }

    req.validated = validated;
    next();
  };
}

export function getValidatedBody<T>(req: Request): T {
  const validated = req.validated;
  if (!validated || validated.body === undefined) {
    throw AppErrors.internal('Validated body missing from request context');
  }
  return validated.body as T;
}

export function getValidatedParams<T>(req: Request): T {
  const validated = req.validated;
  if (!validated || validated.params === undefined) {
    throw AppErrors.internal('Validated params missing from request context');
  }
  return validated.params as T;
}

export function getValidatedQuery<T>(req: Request): T {
  const validated = req.validated;
  if (!validated || validated.query === undefined) {
    throw AppErrors.internal('Validated query missing from request context');
  }
  return validated.query as T;
}
