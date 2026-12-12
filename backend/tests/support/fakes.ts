import type { TokenVerifier, VerifiedUser } from '../../src/auth/auth.middleware.js';
import { ConflictError, NotFoundError } from '../../src/common/errors.js';
import type {
  AuditEntry,
  Member,
  Organization,
  OrganizationRepository,
  UserDirectory,
} from '../../src/organizations/organization.types.js';
import type { Role } from '../../src/organizations/roles.js';

// TEST-ONLY doubles. Never imported from src/.

export class FakeTokenVerifier implements TokenVerifier {
  constructor(private readonly users: Record<string, VerifiedUser>) {}
  async verify(token: string): Promise<VerifiedUser> {
    const u = this.users[token];
    if (!u) throw new Error('bad token');
    return u;
  }
}

export class FakeDirectory implements UserDirectory {
  constructor(private readonly users: VerifiedUser[]) {}
  async findByEmail(email: string) {
    const u = this.users.find((x) => x.email === email);
    return u ? { uid: u.uid, email: u.email, displayName: u.displayName, emailVerified: u.emailVerified } : null;
  }
}

export class InMemoryOrgRepo implements OrganizationRepository {
  orgs = new Map<string, Organization>();
  members = new Map<string, Member>(); // key orgId/uid
  audit: (AuditEntry & { orgId: string })[] = [];
  private n = 0;
  private key = (o: string, u: string) => `${o}/${u}`;

  async createOrganization(input: { name: string; owner: { uid: string; email: string; displayName: string | null } }) {
    const id = `org${++this.n}`;
    const now = new Date().toISOString();
    const organization: Organization = { id, name: input.name, ownerUid: input.owner.uid, createdAt: now, updatedAt: now };
    const membership: Member = { ...input.owner, orgId: id, role: 'owner', createdAt: now, updatedAt: now };
    this.orgs.set(id, organization);
    this.members.set(this.key(id, input.owner.uid), membership);
    return { organization, membership };
  }
  async getOrganization(id: string) {
    return this.orgs.get(id) ?? null;
  }
  async updateOrganization(id: string, patch: { name: string }, audit: AuditEntry) {
    const o = this.orgs.get(id);
    if (!o) throw new NotFoundError();
    const next = { ...o, ...patch };
    this.orgs.set(id, next);
    this.audit.push({ ...audit, orgId: id });
    return next;
  }
  async getMember(orgId: string, uid: string) {
    return this.members.get(this.key(orgId, uid)) ?? null;
  }
  async listMembers(orgId: string) {
    return [...this.members.values()].filter((m) => m.orgId === orgId);
  }
  async listMembershipsForUser(uid: string) {
    return [...this.members.values()].filter((m) => m.uid === uid);
  }
  async addMember(orgId: string, m: { uid: string; email: string; displayName: string | null; role: Role }, audit: AuditEntry) {
    if (this.members.has(this.key(orgId, m.uid))) throw new ConflictError();
    const now = new Date().toISOString();
    const member: Member = { ...m, orgId, createdAt: now, updatedAt: now };
    this.members.set(this.key(orgId, m.uid), member);
    this.audit.push({ ...audit, orgId });
    return member;
  }
  async updateMemberRole(orgId: string, uid: string, expected: Role, role: Role, audit: AuditEntry) {
    const m = this.members.get(this.key(orgId, uid));
    if (!m) throw new NotFoundError();
    if (m.role !== expected) throw new ConflictError();
    const next = { ...m, role };
    this.members.set(this.key(orgId, uid), next);
    this.audit.push({ ...audit, orgId });
    return next;
  }
  async removeMember(orgId: string, uid: string, expected: Role, audit: AuditEntry) {
    const m = this.members.get(this.key(orgId, uid));
    if (!m) throw new NotFoundError();
    if (m.role !== expected) throw new ConflictError();
    this.members.delete(this.key(orgId, uid));
    this.audit.push({ ...audit, orgId });
  }
}

export const USERS: Record<string, VerifiedUser> = {
  'tok-alice': { uid: 'alice', email: 'alice@a.com', emailVerified: true, displayName: 'Alice' },
  'tok-bob': { uid: 'bob', email: 'bob@b.com', emailVerified: true, displayName: 'Bob' },
  'tok-carol': { uid: 'carol', email: 'carol@a.com', emailVerified: true, displayName: 'Carol' },
  'tok-dave': { uid: 'dave', email: 'dave@a.com', emailVerified: true, displayName: 'Dave' },
  'tok-erin': { uid: 'erin', email: 'erin@a.com', emailVerified: true, displayName: 'Erin' },
  'tok-unverified': { uid: 'frank', email: 'frank@a.com', emailVerified: false, displayName: null },
};
