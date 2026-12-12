import type { Auth } from 'googleapis';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { ApprovalExecutionService } from '../../src/approvals/approval.execution.service.js';
import { CrmService } from '../../src/crm/crm.service.js';
import { adminAuth, adminDb } from '../../src/firebase/admin.js';
import { FirebaseTokenVerifier, FirebaseUserDirectory } from '../../src/firebase/firebase.auth.js';
import {
  FirestoreApprovalRepository,
  FirestoreAuditLogRepository,
  FirestoreIntegrationRepository,
} from '../../src/firebase/firestore.ai.repository.js';
import {
  FirestoreCustomerRepository,
  FirestoreEmailRepository,
  FirestoreInteractionRepository,
  FirestoreInvoiceRepository,
  FirestoreLeadRepository,
  FirestoreMeetingRepository,
  FirestoreNotificationRepository,
  FirestorePaymentRepository,
  FirestoreTaskRepository,
} from '../../src/firebase/firestore.crm.repository.js';
import { FirestoreOrganizationRepository } from '../../src/firebase/firestore.organization.repository.js';
import { GoogleCalendarIntegrationService, type CalendarClient } from '../../src/integrations/calendar.service.js';
import { GmailIntegrationService, type GmailClient } from '../../src/integrations/gmail.service.js';
import { GoogleOAuthService, type GoogleOAuthAdapter } from '../../src/integrations/google-oauth.service.js';

const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;

async function signUp(email: string): Promise<string> {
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
  return ((await login.json()) as { idToken: string }).idToken;
}

describe('Phase 11 Google OAuth, Gmail & Calendar Integrations (emulators, mocked Google APIs)', () => {
  let app: ReturnType<typeof createApp>;
  let approvalRepo: FirestoreApprovalRepository;
  let ownerTok: string;
  let mgrTok: string;
  let empTok: string;
  let otherTok: string;
  let orgA: string;

  let simulateRevoked = false;
  let sentEmailsCount = 0;
  let createdCalEventsCount = 0;

  beforeAll(async () => {
    if (!AUTH || !process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside Auth + Firestore emulators');
    process.env.FIREBASE_PROJECT_ID = 'synapse-rules-test';

    const db = adminDb();
    const orgRepo = new FirestoreOrganizationRepository(db);
    const auditRepo = new FirestoreAuditLogRepository(db);
    const emailRepo = new FirestoreEmailRepository(db);
    const integrationRepo = new FirestoreIntegrationRepository(db);
    approvalRepo = new FirestoreApprovalRepository(db);

    const crmRepos = {
      orgs: orgRepo,
      customers: new FirestoreCustomerRepository(db),
      leads: new FirestoreLeadRepository(db),
      interactions: new FirestoreInteractionRepository(db),
      invoices: new FirestoreInvoiceRepository(db),
      payments: new FirestorePaymentRepository(db),
      meetings: new FirestoreMeetingRepository(db),
      tasks: new FirestoreTaskRepository(db),
      notifications: new FirestoreNotificationRepository(db),
      audit: auditRepo,
    };
    const crmService = new CrmService(crmRepos);

    const mockAdapter: GoogleOAuthAdapter = {
      generateAuthUrl: ({ state, redirectUri }) =>
        `https://accounts.google.com/o/oauth2/v2/auth?state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}`,
      exchangeCode: async (code) => ({
        refreshToken: `refresh-token-for-${code}`,
        accessToken: 'access-tok',
        expiryDateMs: Date.now() + 3600_000,
        accountEmail: 'ops@acme.com',
        scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
      }),
      createAuthorizedClient: () => ({}) as Auth.OAuth2Client,
      revokeToken: async () => {},
    };

    const oauthService = new GoogleOAuthService(
      db,
      integrationRepo,
      auditRepo,
      {
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
        redirectUri: 'http://localhost:4000/api/integrations/google/callback',
        allowedRedirectUris: ['http://localhost:4000/api/integrations/google/callback'],
        encryptionKey: 'test-encryption-key-at-least-32-chars!!',
      },
      mockAdapter,
    );

    const mockGmailClient = (): GmailClient => ({
      async listMessages() {
        if (simulateRevoked) throw new Error('invalid_grant: Token has been revoked');
        return { messages: [{ id: 'gm_1', threadId: 'th_1' }], nextPageToken: 'page_2' };
      },
      async getMessage(id) {
        return {
          id,
          threadId: 'th_1',
          from: 'client@novatech.io',
          to: ['ops@acme.com'],
          subject: 'Invoice Question',
          bodyText: 'Can you confirm our balance?',
        };
      },
      async createDraft() {
        return { draftId: 'draft_1' };
      },
      async sendMessage() {
        sentEmailsCount++;
        return { messageId: `gm_sent_${sentEmailsCount}`, threadId: 'th_1' };
      },
    });

    const mockCalendarClient = (): CalendarClient => ({
      async listEvents() {
        return {
          events: [
            {
              id: 'gcal_1',
              summary: 'Q4 Renewal Call',
              description: 'Sync with NovaTech',
              startTime: '2027-05-01T10:00:00.000Z',
              endTime: '2027-05-01T10:30:00.000Z',
              attendees: ['elena@novatech.io'],
              htmlLink: 'https://calendar.google.com/event?eid=1',
              status: 'confirmed',
            },
          ],
          nextSyncToken: 'sync_tok_2',
        };
      },
      async getFreeBusy() {
        return [{ start: '2027-05-01T10:00:00.000Z', end: '2027-05-01T10:30:00.000Z' }];
      },
      async createEvent() {
        createdCalEventsCount++;
        return { eventId: `gcal_new_${createdCalEventsCount}`, htmlLink: 'https://calendar.google.com/event?eid=2' };
      },
      async updateEvent(eventId) {
        return { eventId };
      },
      async cancelEvent() {},
    });

    const gmailService = new GmailIntegrationService(db, oauthService, emailRepo, integrationRepo, auditRepo, mockGmailClient);
    const calendarService = new GoogleCalendarIntegrationService(
      db,
      oauthService,
      crmRepos.meetings,
      integrationRepo,
      auditRepo,
      mockCalendarClient,
    );

    const approvalService = new ApprovalExecutionService(
      approvalRepo,
      crmService,
      emailRepo,
      auditRepo,
      orgRepo,
      integrationRepo,
      gmailService,
      calendarService,
    );

    app = createApp({
      verifier: new FirebaseTokenVerifier(),
      repo: orgRepo,
      directory: new FirebaseUserDirectory(),
      crmRepos,
      approvalService,
      integrationsDeps: {
        integrationsRepo: integrationRepo,
        oauthService,
        gmailService,
        calendarService,
        emailRepo,
      },
      corsOrigins: [],
      rateLimitPerMinute: 10_000,
    });

    const suffix = Date.now();
    ownerTok = await signUp(`p11_own_${suffix}@test.com`);
    mgrTok = await signUp(`p11_mgr_${suffix}@test.com`);
    empTok = await signUp(`p11_emp_${suffix}@test.com`);
    otherTok = await signUp(`p11_oth_${suffix}@test.com`);

    orgA = (
      await request(app).post('/api/organizations').set('Authorization', `Bearer ${ownerTok}`).send({ name: 'P11 Org' }).expect(201)
    ).body.organization.id;
    await request(app).post('/api/organizations').set('Authorization', `Bearer ${otherTok}`).send({ name: 'P11 Other' }).expect(201);

    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `p11_mgr_${suffix}@test.com`, role: 'manager' }).expect(201);
    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `p11_emp_${suffix}@test.com`, role: 'employee' }).expect(201);
  });

  const hdr = (tok: string, orgId = orgA) => ({ Authorization: `Bearer ${tok}`, 'x-org-id': orgId });

  it('validates OAuth state, blocks unauthorized/cross-org access, and strips secrets', async () => {
    // Employee cannot initiate OAuth connect
    await request(app).post('/api/integrations/google/gmail/connect').set(hdr(empTok)).send({}).expect(403);
    // Unlisted redirect URI rejected
    await request(app)
      .post('/api/integrations/google/gmail/connect')
      .set(hdr(ownerTok))
      .send({ redirectUri: 'https://evil.example.com/cb' })
      .expect(400);

    const start = await request(app).post('/api/integrations/google/gmail/connect').set(hdr(ownerTok)).send({}).expect(200);
    const state = start.body.data.state as string;

    // Invalid state rejected
    await request(app).post('/api/integrations/google/callback').set(hdr(ownerTok)).send({ code: 'c1', state: 'bad-state-0000000000' }).expect(401);

    // Valid callback connects Gmail and never exposes encryptedRefreshToken
    const cb = await request(app).post('/api/integrations/google/callback').set(hdr(ownerTok)).send({ code: 'auth-code-1', state }).expect(200);
    expect(cb.body.data.status).toBe('connected');
    expect(cb.body.data.encryptedRefreshToken).toBeUndefined();

    // Replay of consumed state rejected
    await request(app).post('/api/integrations/google/callback').set(hdr(ownerTok)).send({ code: 'auth-code-1', state }).expect(401);

    // Cross-org access blocked
    await request(app).get('/api/integrations').set(hdr(otherTok, orgA)).expect(403);
  });

  it('syncs Gmail idempotently, sends approved email via Gmail API, and handles revoked tokens', async () => {
    const s1 = await request(app).post('/api/integrations/gmail/sync').set(hdr(empTok)).send({}).expect(200);
    expect(s1.body.data.syncedCount).toBe(1);
    expect(s1.body.data.nextPageToken).toBe('page_2');

    // Second sync skips duplicate
    const s2 = await request(app).post('/api/integrations/gmail/sync').set(hdr(empTok)).send({}).expect(200);
    expect(s2.body.data.syncedCount).toBe(0);
    expect(s2.body.data.skippedDuplicates).toBe(1);

    // Approved email execution sends via Gmail and prevents duplicate send
    const emailApp = await approvalRepo.create(orgA, 'seed', {
      agentName: 'email.agent',
      actionType: 'send_email',
      idempotencyKey: `gmail-send-${Date.now()}`,
      payload: { to: ['client@novatech.io'], subject: 'Approved Reply', bodyText: 'Balance is $0.' },
      reason: 'Send reply',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const sentRes = await request(app).post(`/api/approvals/${emailApp.id}/approve`).set(hdr(mgrTok)).expect(200);
    expect(sentRes.body.data.status).toBe('COMPLETED');
    expect(sentEmailsCount).toBe(1);

    // Duplicate approve blocked
    await request(app).post(`/api/approvals/${emailApp.id}/approve`).set(hdr(mgrTok)).expect(409);
    expect(sentEmailsCount).toBe(1);

    // Revoked token marks integration revoked
    simulateRevoked = true;
    await request(app).post('/api/integrations/gmail/sync').set(hdr(empTok)).send({}).expect(401);
    simulateRevoked = false;
    const listRes = await request(app).get('/api/integrations').set(hdr(empTok)).expect(200);
    const gmailRec = (listRes.body.data.items as { provider: string; status: string }[]).find((i) => i.provider === 'gmail');
    expect(gmailRec?.status).toBe('revoked');

    // Disconnect works
    await request(app).post('/api/integrations/google/gmail/disconnect').set(hdr(ownerTok)).expect(204);
  });

  it('connects Google Calendar, syncs events idempotently, and executes approved calendar events', async () => {
    const start = await request(app).post('/api/integrations/google/google_calendar/connect').set(hdr(ownerTok)).send({}).expect(200);
    await request(app).post('/api/integrations/google/callback').set(hdr(ownerTok)).send({ code: 'cal-code', state: start.body.data.state }).expect(200);

    const c1 = await request(app).post('/api/integrations/calendar/sync').set(hdr(empTok)).send({}).expect(200);
    expect(c1.body.data.syncedCount).toBe(1);
    const c2 = await request(app).post('/api/integrations/calendar/sync').set(hdr(empTok)).send({}).expect(200);
    expect(c2.body.data.skippedDuplicates).toBe(1);

    // Approved create_calendar_event creates both CRM meeting and Google Calendar event
    const calApp = await approvalRepo.create(orgA, 'seed', {
      agentName: 'scheduler.agent',
      actionType: 'create_calendar_event',
      idempotencyKey: `cal-create-${Date.now()}`,
      payload: {
        title: 'Demo Session',
        startTime: '2027-06-01T14:00:00.000Z',
        endTime: '2027-06-01T14:30:00.000Z',
      },
      reason: 'Schedule demo',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const res = await request(app).post(`/api/approvals/${calApp.id}/approve`).set(hdr(mgrTok)).expect(200);
    expect(res.body.data.status).toBe('COMPLETED');
    expect(createdCalEventsCount).toBe(1);
  });
});
