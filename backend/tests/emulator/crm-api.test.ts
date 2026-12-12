import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { adminAuth, adminDb } from '../../src/firebase/admin.js';
import { FirebaseTokenVerifier, FirebaseUserDirectory } from '../../src/firebase/firebase.auth.js';
import { FirestoreAuditLogRepository } from '../../src/firebase/firestore.ai.repository.js';
import {
  FirestoreCustomerRepository,
  FirestoreInteractionRepository,
  FirestoreInvoiceRepository,
  FirestoreLeadRepository,
  FirestoreMeetingRepository,
  FirestoreNotificationRepository,
  FirestorePaymentRepository,
  FirestoreTaskRepository,
} from '../../src/firebase/firestore.crm.repository.js';
import { FirestoreOrganizationRepository } from '../../src/firebase/firestore.organization.repository.js';

const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;

async function signUp(email: string): Promise<{ token: string; uid: string }> {
  const res = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123', returnSecureToken: true }),
  });
  const body = (await res.json()) as { localId: string };
  await adminAuth().updateUser(body.localId, { emailVerified: true });
  const login = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123', returnSecureToken: true }),
  });
  return { token: ((await login.json()) as { idToken: string }).idToken, uid: body.localId };
}

describe('CRM APIs end-to-end (Auth + Firestore emulators)', () => {
  let app: ReturnType<typeof createApp>;
  let notificationsRepo: FirestoreNotificationRepository;

  let ownerTok: string;
  let adminTok: string;
  let managerTok: string;
  let empTok: string;
  let empUid: string;
  let otherTok: string;
  let orgA: string;
  let orgB: string;

  beforeAll(async () => {
    if (!AUTH || !process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside Auth + Firestore emulators');
    process.env.FIREBASE_PROJECT_ID = 'synapse-rules-test';

    const db = adminDb();
    const orgRepo = new FirestoreOrganizationRepository(db);
    notificationsRepo = new FirestoreNotificationRepository(db);

    app = createApp({
      verifier: new FirebaseTokenVerifier(),
      repo: orgRepo,
      directory: new FirebaseUserDirectory(),
      crmRepos: {
        orgs: orgRepo,
        customers: new FirestoreCustomerRepository(db),
        leads: new FirestoreLeadRepository(db),
        interactions: new FirestoreInteractionRepository(db),
        invoices: new FirestoreInvoiceRepository(db),
        payments: new FirestorePaymentRepository(db),
        meetings: new FirestoreMeetingRepository(db),
        tasks: new FirestoreTaskRepository(db),
        notifications: notificationsRepo,
        audit: new FirestoreAuditLogRepository(db),
      },
      corsOrigins: [],
      rateLimitPerMinute: 10_000,
    });

    const suffix = Date.now();
    ownerTok = (await signUp(`crm_owner_${suffix}@test.com`)).token;
    adminTok = (await signUp(`crm_admin_${suffix}@test.com`)).token;
    managerTok = (await signUp(`crm_mgr_${suffix}@test.com`)).token;
    const emp = await signUp(`crm_emp_${suffix}@test.com`);
    empTok = emp.token;
    empUid = emp.uid;
    otherTok = (await signUp(`crm_other_${suffix}@test.com`)).token;

    orgA = (
      await request(app).post('/api/organizations').set('Authorization', `Bearer ${ownerTok}`).send({ name: 'Org A' }).expect(201)
    ).body.organization.id;
    orgB = (
      await request(app).post('/api/organizations').set('Authorization', `Bearer ${otherTok}`).send({ name: 'Org B' }).expect(201)
    ).body.organization.id;

    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `crm_admin_${suffix}@test.com`, role: 'admin' }).expect(201);
    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `crm_mgr_${suffix}@test.com`, role: 'manager' }).expect(201);
    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `crm_emp_${suffix}@test.com`, role: 'employee' }).expect(201);
  });

  const hdr = (tok: string, orgId = orgA) => ({ Authorization: `Bearer ${tok}`, 'x-org-id': orgId });

  it('rejects unauthenticated and cross-organization requests', async () => {
    await request(app).get('/api/customers').expect(401);
    await request(app).get('/api/customers').set(hdr(otherTok, orgA)).expect(403);
    await request(app).post('/api/customers').set(hdr(otherTok, orgA)).send({ name: 'X', email: 'x@x.com' }).expect(403);
  });

  it('supports Customer CRUD, filtering, pagination, interactions, and manager-only archiving', async () => {
    const c1 = await request(app).post('/api/customers').set(hdr(empTok)).send({ name: 'NovaTech', email: 'elena@novatech.io', status: 'vip' }).expect(201);
    await request(app).post('/api/customers').set(hdr(empTok)).send({ name: 'Apex', email: 'apex@apex.io', status: 'active' }).expect(201);
    // Duplicate email rejected
    await request(app).post('/api/customers').set(hdr(empTok)).send({ name: 'Dup', email: 'elena@novatech.io' }).expect(409);
    // Spoofed orgId rejected
    await request(app).post('/api/customers').set(hdr(empTok)).send({ name: 'Spoof', email: 's@s.io', orgId: orgB }).expect(400);

    // Pagination & filter
    const page1 = await request(app).get('/api/customers?limit=1').set(hdr(empTok)).expect(200);
    expect(page1.body.data.items).toHaveLength(1);
    expect(page1.body.data.nextCursor).toBeTruthy();

    const vipList = await request(app).get('/api/customers?status=vip&search=nova').set(hdr(empTok)).expect(200);
    expect(vipList.body.data.items).toHaveLength(1);

    // Interactions
    await request(app).post('/api/interactions').set(hdr(empTok)).send({ customerId: c1.body.data.id, type: 'call', summary: 'Discovery call' }).expect(201);
    const hist = await request(app).get(`/api/customers/${c1.body.data.id}/interactions`).set(hdr(empTok)).expect(200);
    expect(hist.body.data.items).toHaveLength(1);

    // Employee cannot archive; manager can
    await request(app).post(`/api/customers/${c1.body.data.id}/archive`).set(hdr(empTok)).expect(403);
    const archived = await request(app).post(`/api/customers/${c1.body.data.id}/archive`).set(hdr(managerTok)).expect(200);
    expect(archived.body.data.status).toBe('inactive');
  });

  it('supports Lead creation, role-gated assignment, and atomic conversion', async () => {
    const lead = await request(app).post('/api/leads').set(hdr(empTok)).send({ name: 'Priya', email: 'priya@lumina.ai', estimatedValue: 5000 }).expect(201);
    const leadId = lead.body.data.id as string;

    await request(app).post(`/api/leads/${leadId}/assign`).set(hdr(empTok)).send({ assignedUid: empUid }).expect(403);
    await request(app).post(`/api/leads/${leadId}/assign`).set(hdr(managerTok)).send({ assignedUid: empUid }).expect(200);

    const conv = await request(app).post(`/api/leads/${leadId}/convert`).set(hdr(empTok)).expect(201);
    expect(conv.body.data.lead.status).toBe('won');
    expect(conv.body.data.customer.email).toBe('priya@lumina.ai');

    // Duplicate conversion rejected
    await request(app).post(`/api/leads/${leadId}/convert`).set(hdr(empTok)).expect(409);
  });

  it('enforces server-side Invoice calculation, Payment duplicate/overpayment guards, and Admin-only cancel', async () => {
    const cust = await request(app).post('/api/customers').set(hdr(empTok)).send({ name: 'BillCo', email: 'bill@billco.io' }).expect(201);

    // Employee cannot create invoice
    await request(app).post('/api/invoices').set(hdr(empTok)).send({
      customerId: cust.body.data.id,
      lineItems: [{ description: 'Work', quantity: 1, unitPrice: 100 }],
      dueDate: '2026-12-31T00:00:00.000Z',
    }).expect(403);

    const inv = await request(app).post('/api/invoices').set(hdr(managerTok)).send({
      customerId: cust.body.data.id,
      invoiceNumber: `INV-${Date.now()}`,
      lineItems: [{ description: 'Retainer', quantity: 2, unitPrice: 500 }],
      taxRatePercent: 10,
      discountAmount: 100,
      dueDate: '2026-12-31T00:00:00.000Z',
    }).expect(201);
    expect(inv.body.data.totalAmount).toBe(990);

    // Overpayment rejected
    await request(app).post('/api/payments').set(hdr(managerTok)).send({ invoiceId: inv.body.data.id, amount: 1500, reference: 'REF-1' }).expect(400);

    // Partial payment + duplicate reference guard
    await request(app).post('/api/payments').set(hdr(managerTok)).send({ invoiceId: inv.body.data.id, amount: 400, reference: 'REF-1' }).expect(201);
    await request(app).post('/api/payments').set(hdr(managerTok)).send({ invoiceId: inv.body.data.id, amount: 100, reference: 'REF-1' }).expect(409);

    // Manager cannot cancel invoice; Admin can
    await request(app).post(`/api/invoices/${inv.body.data.id}/cancel`).set(hdr(managerTok)).expect(403);
    const cancelled = await request(app).post(`/api/invoices/${inv.body.data.id}/cancel`).set(hdr(adminTok)).expect(200);
    expect(cancelled.body.data.status).toBe('cancelled');
  });

  it('detects Meeting conflicts, enforces Task RBAC, isolates Notifications, and writes Audit logs', async () => {
    await request(app).post('/api/meetings').set(hdr(empTok)).send({
      title: 'Sync 1',
      startTime: '2026-12-20T10:00:00.000Z',
      endTime: '2026-12-20T11:00:00.000Z',
    }).expect(201);

    // Overlapping meeting rejected
    await request(app).post('/api/meetings').set(hdr(empTok)).send({
      title: 'Sync Overlap',
      startTime: '2026-12-20T10:30:00.000Z',
      endTime: '2026-12-20T11:30:00.000Z',
    }).expect(409);

    // Task CRUD & delete RBAC
    const task = await request(app).post('/api/tasks').set(hdr(empTok)).send({ title: 'Follow up', priority: 'high' }).expect(201);
    await request(app).delete(`/api/tasks/${task.body.data.id}`).set(hdr(empTok)).expect(403);
    await request(app).delete(`/api/tasks/${task.body.data.id}`).set(hdr(managerTok)).expect(204);

    // Notification ownership
    const nOther = await notificationsRepo.create(orgA, 'system', { userId: 'someone-else', type: 'system', title: 'Private', body: 'Secret' });
    const nEmp = await notificationsRepo.create(orgA, 'system', { userId: empUid, type: 'system', title: 'For Emp', body: 'Hello' });

    const empNotifs = await request(app).get('/api/notifications').set(hdr(empTok)).expect(200);
    expect(empNotifs.body.data.items.map((n: { id: string }) => n.id)).toEqual([nEmp.id]);
    await request(app).post(`/api/notifications/${nOther.id}/read`).set(hdr(empTok)).expect(404);
    await request(app).post(`/api/notifications/${nEmp.id}/read`).set(hdr(empTok)).expect(200);

    // Audit logs recorded
    const audit = await adminDb().collection(`organizations/${orgA}/audit_logs`).get();
    expect(audit.size).toBeGreaterThan(5);
  });
});
