import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { adminAuth, adminDb } from '../../src/firebase/admin.js';
import { FirebaseTokenVerifier, FirebaseUserDirectory } from '../../src/firebase/firebase.auth.js';
import { FirestoreOrganizationRepository } from '../../src/firebase/firestore.organization.repository.js';

// Uses the REAL Firebase Admin verifier/directory/repository against the Auth + Firestore emulators.
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;

async function signUp(email: string, verify: boolean): Promise<string> {
  const res = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123', returnSecureToken: true }),
  });
  const body = (await res.json()) as { idToken: string; localId: string };
  if (verify) await adminAuth().updateUser(body.localId, { emailVerified: true });
  // Re-sign-in so the token carries email_verified.
  const login = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123', returnSecureToken: true }),
  });
  return ((await login.json()) as { idToken: string }).idToken;
}

describe('real Firebase auth + Firestore (emulators)', () => {
  let app: ReturnType<typeof createApp>;
  beforeAll(() => {
    if (!AUTH || !process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Auth + Firestore emulators');
    process.env.FIREBASE_PROJECT_ID = 'synapse-rules-test';
    app = createApp({
      verifier: new FirebaseTokenVerifier(),
      repo: new FirestoreOrganizationRepository(adminDb()),
      directory: new FirebaseUserDirectory(),
      corsOrigins: [],
    });
  });

  it('rejects forged tokens and accepts real ones', async () => {
    await request(app).get('/api/me').set('Authorization', 'Bearer not-a-real-jwt').expect(401);
    const token = await signUp('owner1@test.com', true);
    const res = await request(app).get('/api/me').set('Authorization', `Bearer ${token}`).expect(200);
    expect(res.body.user.email).toBe('owner1@test.com');
  });

  it('blocks org creation for unverified emails', async () => {
    const token = await signUp('unverified@test.com', false);
    await request(app).post('/api/organizations').set('Authorization', `Bearer ${token}`).send({ name: 'Nope Inc' }).expect(403);
  });

  it('end to end: create org, add member by email, isolate a different tenant', async () => {
    const ownerTok = await signUp('own2@test.com', true);
    await signUp('emp2@test.com', true);
    const otherTok = await signUp('other2@test.com', true);

    const created = await request(app).post('/api/organizations').set('Authorization', `Bearer ${ownerTok}`).send({ name: 'Real Org' }).expect(201);
    const orgId = created.body.organization.id as string;

    await request(app).post(`/api/organizations/${orgId}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: 'emp2@test.com', role: 'employee' }).expect(201);
    const members = await request(app).get(`/api/organizations/${orgId}/members`).set('Authorization', `Bearer ${ownerTok}`).expect(200);
    expect(members.body).toHaveLength(2);

    await request(app).get(`/api/organizations/${orgId}`).set('Authorization', `Bearer ${otherTok}`).expect(403);
    await request(app).get(`/api/organizations/${orgId}/members`).set('Authorization', `Bearer ${otherTok}`).expect(403);

    // audit log was written transactionally
    const audit = await adminDb().collection(`organizations/${orgId}/audit_logs`).get();
    expect(audit.size).toBe(2);
  });

  it('revoked tokens are rejected', async () => {
    const token = await signUp('revoked@test.com', true);
    await request(app).get('/api/me').set('Authorization', `Bearer ${token}`).expect(200);
    // Revocation has 1-second granularity: ensure the token was issued strictly before it.
    await new Promise((r) => setTimeout(r, 1500));
    const { uid } = await adminAuth().getUserByEmail('revoked@test.com');
    await adminAuth().revokeRefreshTokens(uid);
    await new Promise((r) => setTimeout(r, 1500));
    await request(app).get('/api/me').set('Authorization', `Bearer ${token}`).expect(401);
  });
});
