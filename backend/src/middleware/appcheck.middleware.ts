import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../common/errors.js';

export interface AppCheckVerifier {
  verifyToken(token: string): Promise<{ appId: string }>;
}

/**
 * Verifies `X-Firebase-AppCheck` tokens on API routes.
 *
 * When `enforced` is true (Staging/Production with `APP_CHECK_ENFORCED=true`),
 * requests without a valid App Check token are rejected with 401.
 * Browser OAuth redirects (`/api/integrations/google/callback`) are excluded
 * because they originate from Google's redirect rather than the SPA client.
 */
export function requireAppCheck(
  verifier: AppCheckVerifier | undefined,
  options: { enforced: boolean },
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (req.path === '/integrations/google/callback') {
      next();
      return;
    }

    const token = req.header('X-Firebase-AppCheck')?.trim();
    if (!token) {
      if (options.enforced) {
        next(new UnauthorizedError('Missing Firebase App Check token'));
        return;
      }
      next();
      return;
    }

    if (!verifier) {
      if (options.enforced) {
        next(new UnauthorizedError('App Check verifier not configured'));
        return;
      }
      next();
      return;
    }

    try {
      await verifier.verifyToken(token);
      next();
    } catch {
      next(new UnauthorizedError('Invalid Firebase App Check token'));
    }
  };
}
