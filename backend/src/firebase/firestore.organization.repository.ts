import { FieldValue, type Firestore, type DocumentData, type Timestamp } from 'firebase-admin/firestore';
import { ConflictError, NotFoundError } from '../common/errors.js';
import type {
  AuditEntry,
  Member,
  Organization,
  OrganizationRepository,
} from '../organizations/organization.types.js';
import type { Role } from '../organizations/roles.js';

const iso = (t: Timestamp | undefined): string => (t ? t.toDate().toISOString() : new Date(0).toISOString());

function toOrg(id: string, d: DocumentData): Organization {
  return { id, name: d.name, ownerUid: d.ownerUid, createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt) };
}
function toMember(orgId: string, d: DocumentData): Member {
  return {
    uid: d.uid,
    orgId,
    email: d.email,
    displayName: d.displayName ?? null,
    role: d.role,
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
  };
}

export class FirestoreOrganizationRepository implements OrganizationRepository {
  constructor(private readonly db: Firestore) {}

  private org(orgId: string) {
    return this.db.collection('organizations').doc(orgId);
  }

  private audit(tx: FirebaseFirestore.Transaction, orgId: string, entry: AuditEntry) {
    tx.set(this.org(orgId).collection('audit_logs').doc(), { ...entry, createdAt: FieldValue.serverTimestamp() });
  }

  async createOrganization(input: { name: string; owner: { uid: string; email: string; displayName: string | null } }) {
    const orgRef = this.db.collection('organizations').doc();
    const memberRef = orgRef.collection('members').doc(input.owner.uid);
    const userRef = this.db.collection('users').doc(input.owner.uid);
    await this.db.runTransaction(async (tx) => {
      const now = FieldValue.serverTimestamp();
      tx.set(orgRef, { name: input.name, ownerUid: input.owner.uid, createdAt: now, updatedAt: now });
      tx.set(memberRef, {
        uid: input.owner.uid,
        email: input.owner.email,
        displayName: input.owner.displayName,
        role: 'owner',
        createdAt: now,
        updatedAt: now,
      });
      tx.set(
        userRef,
        { email: input.owner.email, displayName: input.owner.displayName, defaultOrgId: orgRef.id, updatedAt: now },
        { merge: true },
      );
      this.audit(tx, orgRef.id, { actorUid: input.owner.uid, action: 'organization.create' });
    });
    const [orgSnap, memSnap] = await Promise.all([orgRef.get(), memberRef.get()]);
    return { organization: toOrg(orgRef.id, orgSnap.data()!), membership: toMember(orgRef.id, memSnap.data()!) };
  }

  async getOrganization(orgId: string) {
    const s = await this.org(orgId).get();
    return s.exists ? toOrg(s.id, s.data()!) : null;
  }

  async updateOrganization(orgId: string, patch: { name: string }, audit: AuditEntry) {
    await this.db.runTransaction(async (tx) => {
      const ref = this.org(orgId);
      if (!(await tx.get(ref)).exists) throw new NotFoundError('Organization not found');
      tx.update(ref, { name: patch.name, updatedAt: FieldValue.serverTimestamp() });
      this.audit(tx, orgId, audit);
    });
    return (await this.getOrganization(orgId))!;
  }

  async getMember(orgId: string, uid: string) {
    const s = await this.org(orgId).collection('members').doc(uid).get();
    return s.exists ? toMember(orgId, s.data()!) : null;
  }

  async listMembers(orgId: string) {
    const snap = await this.org(orgId).collection('members').orderBy('createdAt').limit(500).get();
    return snap.docs.map((d) => toMember(orgId, d.data()));
  }

  async listMembershipsForUser(uid: string) {
    // Requires the collection-group field override on members.uid (see firestore.indexes.json).
    const snap = await this.db.collectionGroup('members').where('uid', '==', uid).get();
    return snap.docs.map((d) => toMember(d.ref.parent.parent!.id, d.data()));
  }

  async addMember(orgId: string, m: { uid: string; email: string; displayName: string | null; role: Role }, audit: AuditEntry) {
    const ref = this.org(orgId).collection('members').doc(m.uid);
    await this.db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists) throw new ConflictError('User is already a member');
      const now = FieldValue.serverTimestamp();
      tx.set(ref, { uid: m.uid, email: m.email, displayName: m.displayName, role: m.role, createdAt: now, updatedAt: now });
      this.audit(tx, orgId, audit);
    });
    return toMember(orgId, (await ref.get()).data()!);
  }

  async updateMemberRole(orgId: string, uid: string, expectedRole: Role, role: Role, audit: AuditEntry) {
    const ref = this.org(orgId).collection('members').doc(uid);
    await this.db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) throw new NotFoundError('Member not found');
      if (s.data()!.role !== expectedRole) throw new ConflictError('Member changed concurrently');
      tx.update(ref, { role, updatedAt: FieldValue.serverTimestamp() });
      this.audit(tx, orgId, audit);
    });
    return toMember(orgId, (await ref.get()).data()!);
  }

  async removeMember(orgId: string, uid: string, expectedRole: Role, audit: AuditEntry) {
    const ref = this.org(orgId).collection('members').doc(uid);
    await this.db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) throw new NotFoundError('Member not found');
      if (s.data()!.role !== expectedRole) throw new ConflictError('Member changed concurrently');
      tx.delete(ref);
      this.audit(tx, orgId, audit);
    });
  }
}
