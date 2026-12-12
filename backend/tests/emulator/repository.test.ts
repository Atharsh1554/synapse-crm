import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { beforeAll, describe, expect, it } from 'vitest';
import { FirestoreOrganizationRepository } from '../../src/firebase/firestore.organization.repository.js';

// Requires FIRESTORE_EMULATOR_HOST (set by `firebase emulators:exec`). Uses the REAL repository.
describe('FirestoreOrganizationRepository (emulator)', () => {
  let repo: FirestoreOrganizationRepository;
  beforeAll(() => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
    if (!getApps().length) initializeApp({ projectId: 'synapse-repo-test' });
    repo = new FirestoreOrganizationRepository(getFirestore());
  });

  const owner = (uid: string) => ({ uid, email: `${uid}@x.com`, displayName: uid });

  it('creates org + owner membership atomically and lists memberships', async () => {
    const { organization, membership } = await repo.createOrganization({ name: 'Acme', owner: owner('u1') });
    expect(membership.role).toBe('owner');
    expect((await repo.listMembershipsForUser('u1')).map((m) => m.orgId)).toContain(organization.id);
  });

  it('isolates memberships between users and orgs', async () => {
    const a = await repo.createOrganization({ name: 'A', owner: owner('iso1') });
    const b = await repo.createOrganization({ name: 'B', owner: owner('iso2') });
    expect(await repo.getMember(a.organization.id, 'iso2')).toBeNull();
    expect(await repo.getMember(b.organization.id, 'iso1')).toBeNull();
  });

  it('rejects duplicate members and stale role changes', async () => {
    const { organization } = await repo.createOrganization({ name: 'C', owner: owner('o3') });
    const audit = { actorUid: 'o3', action: 't' };
    await repo.addMember(organization.id, { ...owner('m3'), role: 'employee' }, audit);
    await expect(repo.addMember(organization.id, { ...owner('m3'), role: 'employee' }, audit)).rejects.toThrow();
    await expect(repo.updateMemberRole(organization.id, 'm3', 'manager', 'admin', audit)).rejects.toThrow();
    const updated = await repo.updateMemberRole(organization.id, 'm3', 'employee', 'manager', audit);
    expect(updated.role).toBe('manager');
  });
});
