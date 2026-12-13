import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { AnalyticsService } from '../../src/analytics/analytics.service.js';
import { DailyBriefingService } from '../../src/analytics/briefing.service.js';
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
import { FcmService, type FcmMessagingAdapter } from '../../src/notifications/fcm.service.js';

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

describe('Phase 12 Analytics, Daily Briefings, Notifications & FCM (emulators)', () => {
  let app: ReturnType<typeof createApp>;
  let notificationsRepo: FirestoreNotificationRepository;
  let fcmService: FcmService;

  let ownerTok: string;
  let empTok: string;
  let empUid: string;
  let otherTok: string;
  let orgA: string;

  beforeAll(async () => {
    if (!AUTH || !process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside Auth + Firestore emulators');
    process.env.FIREBASE_PROJECT_ID = 'synapse-rules-test';

    const db = adminDb();
    const orgRepo = new FirestoreOrganizationRepository(db);
    const auditRepo = new FirestoreAuditLogRepository(db);
    notificationsRepo = new FirestoreNotificationRepository(db);

    const crmRepos = {
      orgs: orgRepo,
      customers: new FirestoreCustomerRepository(db),
      leads: new FirestoreLeadRepository(db),
      interactions: new FirestoreInteractionRepository(db),
      invoices: new FirestoreInvoiceRepository(db),
      payments: new FirestorePaymentRepository(db),
      meetings: new FirestoreMeetingRepository(db),
      tasks: new FirestoreTaskRepository(db),
      notifications: notificationsRepo,
      audit: auditRepo,
    };

    const analyticsService = new AnalyticsService(db);
    const briefingService = new DailyBriefingService(db, analyticsService);

    const mockMessaging: FcmMessagingAdapter = {
      async sendMulticast(tokens) {
        const invalidTokens = tokens.filter((t) => t.includes('invalid'));
        return { successCount: tokens.length - invalidTokens.length, invalidTokens };
      },
    };
    fcmService = new FcmService(db, auditRepo, mockMessaging, 'test-fcm-encryption-key-32-chars-ok');

    app = createApp({
      verifier: new FirebaseTokenVerifier(),
      repo: orgRepo,
      directory: new FirebaseUserDirectory(),
      crmRepos,
      analyticsDeps: { analyticsService, briefingService },
      notificationsExtrasDeps: { notifications: notificationsRepo, fcmService },
      corsOrigins: [],
      rateLimitPerMinute: 10_000,
    });

    const suffix = Date.now();
    ownerTok = (await signUp(`p12_own_${suffix}@test.com`)).token;
    const emp = await signUp(`p12_emp_${suffix}@test.com`);
    empTok = emp.token;
    empUid = emp.uid;
    otherTok = (await signUp(`p12_oth_${suffix}@test.com`)).token;

    orgA = (
      await request(app).post('/api/organizations').set('Authorization', `Bearer ${ownerTok}`).send({ name: 'P12 Org' }).expect(201)
    ).body.organization.id;
    await request(app).post('/api/organizations').set('Authorization', `Bearer ${otherTok}`).send({ name: 'P12 Other' }).expect(201);

    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `p12_emp_${suffix}@test.com`, role: 'employee' }).expect(201);

    // Seed real CRM data: 1 customer, 1 open lead ($8000 estimate), 1 paid invoice ($1000 actual)
    const cust = await request(app).post('/api/customers').set(hdr(ownerTok)).send({ name: 'C1', email: 'c1@p12.com' }).expect(201);
    await request(app).post('/api/leads').set(hdr(ownerTok)).send({ name: 'L1', email: 'l1@p12.com', estimatedValue: 8000 }).expect(201);
    const inv = await request(app).post('/api/invoices').set(hdr(ownerTok)).send({
      customerId: cust.body.data.id,
      invoiceNumber: `INV-P12-${suffix}`,
      lineItems: [{ description: 'Plan', quantity: 1, unitPrice: 1000 }],
      dueDate: '2026-12-31T00:00:00.000Z',
    }).expect(201);
    await request(app).post('/api/payments').set(hdr(ownerTok)).send({
      invoiceId: inv.body.data.id,
      amount: 1000,
      reference: `PAY-P12-${suffix}`,
    }).expect(201);
  });

  const hdr = (tok: string, orgId = orgA) => ({ Authorization: `Bearer ${tok}`, 'x-org-id': orgId });

  it('computes accurate analytics separating actual revenue from pipeline estimates and enforces tenant isolation', async () => {
    await request(app).get('/api/analytics/summary').expect(401);
    await request(app).get('/api/analytics/summary').set(hdr(otherTok, orgA)).expect(403);

    // Invalid date range rejected
    await request(app)
      .get('/api/analytics/summary?startDate=2026-12-10T00:00:00.000Z&endDate=2026-12-01T00:00:00.000Z')
      .set(hdr(empTok))
      .expect(400);

    const res = await request(app).get('/api/analytics/summary').set(hdr(empTok)).expect(200);
    expect(res.body.data.source).toBe('firestore');
    expect(res.body.data.actuals.revenueCollected).toBe(1000);
    expect(res.body.data.estimates.openPipelineValue).toBe(8000);
    expect(res.body.data.actuals.totalCustomers).toBe(1);
  });

  it('generates unique daily briefings per org+date and enforces manager+ RBAC', async () => {
    await request(app).post('/api/analytics/briefings/today').set(hdr(empTok)).expect(403);
    const b1 = await request(app).post('/api/analytics/briefings/today').set(hdr(ownerTok)).expect(200);
    const b2 = await request(app).post('/api/analytics/briefings/today').set(hdr(ownerTok)).expect(200);
    expect(b1.body.data.id).toBe(b2.body.data.id);

    const list = await request(app).get('/api/analytics/briefings').set(hdr(empTok)).expect(200);
    expect(list.body.data.items).toHaveLength(1);
  });

  it('deduplicates notifications, supports mark-all-read, manages FCM tokens, and cleans invalid tokens', async () => {
    // Deduplication via dedupeKey
    const n1 = await notificationsRepo.create(orgA, 'system', {
      userId: empUid,
      type: 'invoice_overdue',
      title: 'Overdue',
      body: 'INV-1',
      dedupeKey: 'dedupe-key-1',
    });
    const n2 = await notificationsRepo.create(orgA, 'system', {
      userId: empUid,
      type: 'invoice_overdue',
      title: 'Overdue',
      body: 'INV-1',
      dedupeKey: 'dedupe-key-1',
    });
    expect(n1.id).toBe(n2.id);

    const markAll = await request(app).post('/api/notifications/read-all').set(hdr(empTok)).expect(200);
    expect(markAll.body.data.updatedCount).toBe(1);

    // Verify notification listing with and without unreadOnly filter
    await notificationsRepo.create(orgA, 'system', {
      userId: empUid,
      type: 'task_assigned',
      title: 'Unread Task',
      body: 'Check task',
      dedupeKey: 'dedupe-key-unread',
    });
    const allNotifs = await request(app).get('/api/notifications').set(hdr(empTok)).expect(200);
    expect(allNotifs.body.data.items.length).toBeGreaterThanOrEqual(2);
    const unreadNotifs = await request(app).get('/api/notifications?unreadOnly=true').set(hdr(empTok)).expect(200);
    expect(unreadNotifs.body.data.items.every((n: { read: boolean }) => n.read === false)).toBe(true);
    expect(unreadNotifs.body.data.items.length).toBe(1);

    // FCM token registration, invalid token cleanup, and preference opt-out
    await request(app).post('/api/notifications/fcm-tokens').set(hdr(empTok)).send({
      token: 'valid-fcm-device-token-0001',
      platform: 'web',
    }).expect(201);
    await request(app).post('/api/notifications/fcm-tokens').set(hdr(empTok)).send({
      token: 'invalid-fcm-device-token-0002',
      platform: 'android',
    }).expect(201);

    const analyticsSummary = await request(app).get('/api/analytics/summary').set(hdr(ownerTok)).expect(200);
    expect(analyticsSummary.body.data.dataCompleteness).toEqual({
      complete: true,
      truncatedCollections: [],
    });

    const pushRes = await fcmService.sendPushToUser(empUid, { title: 'Test', body: 'Hello' });
    expect(pushRes.delivered).toBe(1);
    expect(pushRes.cleanedInvalid).toBe(1);
    const remainingTokens = await fcmService.listDeviceTokens(empUid);
    expect(remainingTokens).toHaveLength(1);
    const storedSnap = await adminDb().collection('users').doc(empUid).collection('fcm_tokens').get();
    expect(storedSnap.docs[0]?.data().encryptedToken).toBeTruthy();
    expect(storedSnap.docs[0]?.data().token).toBeUndefined();

    // Disable push via preferences -> push skipped
    await request(app).put('/api/notifications/preferences').set(hdr(empTok)).send({
      pushEnabled: false,
      invoiceOverdue: true,
      meetingReminder: true,
      dailyBriefing: true,
      taskDeadline: true,
    }).expect(200);
    const skipped = await fcmService.sendPushToUser(empUid, { title: 'Test', body: 'Skipped' });
    expect(skipped.skippedByPreference).toBe(true);
  });
});
