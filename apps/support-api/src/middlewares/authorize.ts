import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '@support-system/contracts';
import { AppErrors } from '@support-system/result';

export function authorize(...allowedRoles: readonly UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw AppErrors.unauthorized('Authentication required', 'missing_user');
    }

    if (!allowedRoles.includes(req.user.role)) {
      throw AppErrors.forbidden(
        'You do not have permission to perform this action',
        { action: `${req.method} ${req.baseUrl}${req.path}` },
      );
    }

    next();
  };
}
