import type { Request, Response, NextFunction } from 'express';
import { AppErrors } from '@support-system/result';

export const notFoundHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  next(
    AppErrors.notFound(
      'Route',
      req.originalUrl,
      `Route not found - ${req.originalUrl}`,
    ),
  );
};
