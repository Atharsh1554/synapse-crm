import { ForbiddenError } from '../common/errors.js';
import { parse } from '../common/validate.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import { hasAtLeast, type Role } from '../organizations/roles.js';
import { orgIdSchema } from '../schemas/common.schema.js';

export interface TenantContext {
  orgId: string;
  actorUid: string;
  role: Role;
}

/**
 * Verifies organization membership and minimum role directly against the organization
 * repository (never trusting client-supplied orgId or role claims).
 * Required because Firebase Admin SDK bypasses Firestore Security Rules.
 */
export async function authorizeTenant(
  orgRepo: OrganizationRepository,
  orgId: string,
  actorUid: string,
  minRole: Role = 'employee',
): Promise<TenantContext> {
  const validOrgId = parse(orgIdSchema, orgId);
  const membership = await orgRepo.getMember(validOrgId, actorUid);
  if (!membership) {
    throw new ForbiddenError('Not a member of this organization');
  }
  if (!hasAtLeast(membership.role, minRole)) {
    throw new ForbiddenError('Insufficient role for this operation');
  }
  return { orgId: validOrgId, actorUid, role: membership.role };
}
