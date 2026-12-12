import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../common/errors.js';
import { param, parse } from '../common/validate.js';
import type { Member, OrganizationRepository } from '../organizations/organization.types.js';
import { hasAtLeast, type Role } from '../organizations/roles.js';
import { orgIdSchema } from '../schemas/common.schema.js';

export interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string | null;
}

/** Verifies a Firebase ID token. Production implementation uses the Admin SDK. */
export interface TokenVerifier {
  verify(idToken: string): Promise<VerifiedUser>;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: VerifiedUser;
    membership?: Member;
  }
}

export function requireAuth(verifier: TokenVerifier): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const header = req.header('authorization') ?? '';
      const match = /^Bearer (.+)$/.exec(header);
      if (!match) throw new UnauthorizedError('Missing bearer token');
      try {
        req.user = await verifier.verify(match[1]);
      } catch {
        throw new UnauthorizedError('Invalid or expired token');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Loads the caller's membership for :orgId from the database on every request.
 * Role is never read from the token or from client input.
 */
export function requireOrgMember(repo: OrganizationRepository, minRole: Role = 'employee'): RequestHandler {
  return async (req, _res, next) => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const orgId = param(req, 'orgId');
      const membership = await repo.getMember(orgId, req.user.uid);
      if (!membership) throw new ForbiddenError('Not a member of this organization');
      if (!hasAtLeast(membership.role, minRole)) throw new ForbiddenError('Insufficient role');
      req.membership = membership;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Resolves the active organization from the verified user's memberships and `x-org-id`
 * header (never trusting role or userId from the client). If `x-org-id` is omitted,
 * auto-selects only when the user belongs to exactly one organization.
 */
export function requireActiveOrg(repo: OrganizationRepository, minRole: Role = 'employee'): RequestHandler {
  return async (req, _res, next) => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const rawOrgId = req.header('x-org-id');
      let orgId: string;
      if (rawOrgId && rawOrgId.trim().length > 0) {
        orgId = parse(orgIdSchema, rawOrgId);
      } else {
        const memberships = await repo.listMembershipsForUser(req.user.uid);
        if (memberships.length !== 1) {
          throw new ValidationError('x-org-id header is required');
        }
        orgId = memberships[0].orgId;
      }

      const membership = await repo.getMember(orgId, req.user.uid);
      if (!membership) throw new ForbiddenError('Not a member of this organization');
      if (!hasAtLeast(membership.role, minRole)) throw new ForbiddenError('Insufficient role');
      req.membership = membership;
      next();
    } catch (err) {
      next(err);
    }
  };
}
