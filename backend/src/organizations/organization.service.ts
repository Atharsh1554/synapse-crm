import { ConflictError, ForbiddenError, NotFoundError } from '../common/errors.js';
import type { VerifiedUser } from '../auth/auth.middleware.js';
import type { Member, Organization, OrganizationRepository, UserDirectory } from './organization.types.js';
import { canAssign, canManageMember, type Role } from './roles.js';

export class OrganizationService {
  constructor(
    private readonly repo: OrganizationRepository,
    private readonly directory: UserDirectory,
  ) {}

  async createOrganization(user: VerifiedUser, name: string) {
    if (!user.emailVerified) {
      throw new ForbiddenError('Verify your email before creating an organization');
    }
    return this.repo.createOrganization({
      name,
      owner: { uid: user.uid, email: user.email, displayName: user.displayName },
    });
  }

  async listMyOrganizations(uid: string): Promise<{ organization: Organization; role: Role }[]> {
    const memberships = await this.repo.listMembershipsForUser(uid);
    const result: { organization: Organization; role: Role }[] = [];
    for (const m of memberships) {
      const organization = await this.repo.getOrganization(m.orgId);
      if (organization) result.push({ organization, role: m.role });
    }
    return result;
  }

  async getOrganization(orgId: string): Promise<Organization> {
    const org = await this.repo.getOrganization(orgId);
    if (!org) throw new NotFoundError('Organization not found');
    return org;
  }

  updateOrganization(orgId: string, actor: Member, name: string) {
    return this.repo.updateOrganization(orgId, { name }, { actorUid: actor.uid, action: 'organization.update', details: { name } });
  }

  listMembers(orgId: string) {
    return this.repo.listMembers(orgId);
  }

  async addMember(orgId: string, actor: Member, email: string, role: Role): Promise<Member> {
    if (!canAssign(actor.role, role)) throw new ForbiddenError('You cannot assign this role');
    const target = await this.directory.findByEmail(email);
    if (!target) throw new NotFoundError('No registered user with that email');
    if (!target.emailVerified) throw new ForbiddenError('User has not verified their email');
    if (await this.repo.getMember(orgId, target.uid)) throw new ConflictError('User is already a member');
    return this.repo.addMember(
      orgId,
      { uid: target.uid, email: target.email, displayName: target.displayName, role },
      { actorUid: actor.uid, action: 'member.add', targetUid: target.uid, details: { role } },
    );
  }

  async changeRole(orgId: string, actor: Member, targetUid: string, role: Role): Promise<Member> {
    if (targetUid === actor.uid) throw new ForbiddenError('You cannot change your own role');
    const target = await this.repo.getMember(orgId, targetUid);
    if (!target) throw new NotFoundError('Member not found');
    if (!canManageMember(actor.role, target.role)) throw new ForbiddenError('You cannot modify this member');
    if (!canAssign(actor.role, role)) throw new ForbiddenError('You cannot assign this role');
    return this.repo.updateMemberRole(orgId, targetUid, target.role, role, {
      actorUid: actor.uid,
      action: 'member.role_change',
      targetUid,
      details: { from: target.role, to: role },
    });
  }

  async removeMember(orgId: string, actor: Member, targetUid: string): Promise<void> {
    const target = await this.repo.getMember(orgId, targetUid);
    if (!target) throw new NotFoundError('Member not found');
    if (target.role === 'owner') throw new ForbiddenError('The owner cannot be removed');
    const isSelf = targetUid === actor.uid;
    if (!isSelf && !canManageMember(actor.role, target.role)) throw new ForbiddenError('You cannot remove this member');
    await this.repo.removeMember(orgId, targetUid, target.role, {
      actorUid: actor.uid,
      action: isSelf ? 'member.leave' : 'member.remove',
      targetUid,
    });
  }
}
