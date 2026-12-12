import type { Role } from './roles.js';

export interface Organization {
  id: string;
  name: string;
  ownerUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface Member {
  uid: string;
  orgId: string;
  email: string;
  displayName: string | null;
  role: Role;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEntry {
  actorUid: string;
  action: string;
  targetUid?: string;
  details?: Record<string, unknown>;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string | null;
  defaultOrgId: string | null;
}

/** Storage port. Production implementation is Firestore; tests supply an in-memory one. */
export interface OrganizationRepository {
  createOrganization(input: {
    name: string;
    owner: { uid: string; email: string; displayName: string | null };
  }): Promise<{ organization: Organization; membership: Member }>;
  getOrganization(orgId: string): Promise<Organization | null>;
  updateOrganization(orgId: string, patch: { name: string }, audit: AuditEntry): Promise<Organization>;
  getMember(orgId: string, uid: string): Promise<Member | null>;
  listMembers(orgId: string): Promise<Member[]>;
  listMembershipsForUser(uid: string): Promise<Member[]>;
  addMember(
    orgId: string,
    member: { uid: string; email: string; displayName: string | null; role: Role },
    audit: AuditEntry,
  ): Promise<Member>;
  /** Fails with ConflictError if the membership role no longer equals expectedRole. */
  updateMemberRole(orgId: string, uid: string, expectedRole: Role, role: Role, audit: AuditEntry): Promise<Member>;
  removeMember(orgId: string, uid: string, expectedRole: Role, audit: AuditEntry): Promise<void>;
}

/** Looks up Firebase Auth users (email -> identity). */
export interface UserDirectory {
  findByEmail(email: string): Promise<{ uid: string; email: string; displayName: string | null; emailVerified: boolean } | null>;
}
