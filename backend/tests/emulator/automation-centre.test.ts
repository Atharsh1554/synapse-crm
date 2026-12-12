import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { AutomationService } from '../../src/automation/automation.service.js';
import { adminAuth, adminDb } from '../../src/firebase/admin.js';
import { FirebaseTokenVerifier, FirebaseUserDirectory } from '../../src/firebase/firebase.auth.js';
import {
  FirestoreAgentLogRepository,
  FirestoreApprovalRepository,
  FirestoreAuditLogRepository,
  FirestoreAutomationRuleRepository,
  FirestoreIntegrationRepository,
} from '../../src/firebase/firestore.ai.repository.js';
import { FirestoreOrganizationRepository } from '../../src/firebase/firestore.organization.repository.js';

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

describe('Phase 10 Automation Centre APIs (Auth + Firestore emulators)', () => {
  let app: ReturnType<typeof createApp>;
  let agentLogRepo: FirestoreAgentLogRepository;
  let ownerTok: string;
  let adminTok: string;
  let mgrTok: string;
  let empTok: string;
  let otherTok: string;
  let orgA: string;

  beforeAll(async () => {
    if (!AUTH || !process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside Auth + Firestore emulators');
    process.env.FIREBASE_PROJECT_ID = 'synapse-rules-test';

    const db = adminDb();
    const orgRepo = new FirestoreOrganizationRepository(db);
    agentLogRepo = new FirestoreAgentLogRepository(db);
    const approvalRepo = new FirestoreApprovalRepository(db);
    const ruleRepo = new FirestoreAutomationRuleRepository(db);
    const integrationRepo = new FirestoreIntegrationRepository(db);
    const auditRepo = new FirestoreAuditLogRepository(db);

    const automationService = new AutomationService(
      agentLogRepo,
      approvalRepo,
      ruleRepo,
      integrationRepo,
      auditRepo,
    );

    app = createApp({
      verifier: new FirebaseTokenVerifier(),
      repo: orgRepo,
      directory: new FirebaseUserDirectory(),
      automationService,
      corsOrigins: [],
      rateLimitPerMinute: 10_000,
    });

    const suffix = Date.now();
    ownerTok = await signUp(`p10_own_${suffix}@test.com`);
    adminTok = await signUp(`p10_adm_${suffix}@test.com`);
    mgrTok = await signUp(`p10_mgr_${suffix}@test.com`);
    empTok = await signUp(`p10_emp_${suffix}@test.com`);
    otherTok = await signUp(`p10_oth_${suffix}@test.com`);

    orgA = (
      await request(app).post('/api/organizations').set('Authorization', `Bearer ${ownerTok}`).send({ name: 'P10 Org' }).expect(201)
    ).body.organization.id;
    await request(app).post('/api/organizations').set('Authorization', `Bearer ${otherTok}`).send({ name: 'P10 Other' }).expect(201);

    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `p10_adm_${suffix}@test.com`, role: 'admin' }).expect(201);
    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `p10_mgr_${suffix}@test.com`, role: 'manager' }).expect(201);
    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `p10_emp_${suffix}@test.com`, role: 'employee' }).expect(201);
  });

  const hdr = (tok: string, orgId = orgA) => ({ Authorization: `Bearer ${tok}`, 'x-org-id': orgId });

  it('lists paginated agent runs, retrieves run actions, and enforces manager+ & tenant isolation', async () => {
    const r1 = await agentLogRepo.createRun(orgA, 'u1', {
      userId: 'u1',
      userPrompt: 'Check invoices key=sk-secret1234567890',
      status: 'completed',
      totalTokens: 10,
      estimatedCostUsd: 0,
    });
    await agentLogRepo.createRun(orgA, 'u1', {
      userId: 'u1',
      userPrompt: 'Second run',
      status: 'failed',
      totalTokens: 0,
      estimatedCostUsd: 0,
      errorMessage: 'Provider timeout',
    });
    await agentLogRepo.createAction(orgA, 'u1', {
      runId: r1.id,
      agentName: 'invoice.agent',
      toolName: 'list_invoices',
      inputSummary: { limit: 20 },
      status: 'executed',
    });

    // Unauthorized & employee blocked
    await request(app).get('/api/automation/runs').expect(401);
    await request(app).get('/api/automation/runs').set(hdr(empTok)).expect(403);
    await request(app).get('/api/automation/runs').set(hdr(otherTok, orgA)).expect(403);

    // Pagination & redaction
    const page1 = await request(app).get('/api/automation/runs?limit=1').set(hdr(mgrTok)).expect(200);
    expect(page1.body.data.items).toHaveLength(1);
    expect(page1.body.data.nextCursor).toBeTruthy();

    const detail = await request(app).get(`/api/automation/runs/${r1.id}`).set(hdr(mgrTok)).expect(200);
    expect(detail.body.data.run.userPrompt).not.toContain('sk-secret1234567890');
    expect(detail.body.data.actions).toHaveLength(1);
    expect(detail.body.data.actions[0].toolName).toBe('list_invoices');

    // Cross-tenant run lookup blocked
    await request(app).get(`/api/automation/runs/${r1.id}`).set(hdr(otherTok, orgA)).expect(403);
  });

  it('returns real agent status summary without claiming Gmail/Calendar are live', async () => {
    const res = await request(app).get('/api/automation/status').set(hdr(mgrTok)).expect(200);
    const agents = res.body.data.agents as { agentName: string; status: string }[];
    expect(agents).toHaveLength(5);
    expect(agents.find((a) => a.agentName === 'email.agent')?.status).toBe('Integration required');
    expect(agents.find((a) => a.agentName === 'scheduler.agent')?.status).toBe('Integration required');
  });

  it('enforces Automation Rules CRUD RBAC (manager read, admin+ write), validation, and audit logs', async () => {
    // Employee blocked
    await request(app).get('/api/automation/rules').set(hdr(empTok)).expect(403);

    // Manager cannot create
    await request(app).post('/api/automation/rules').set(hdr(mgrTok)).send({
      name: 'Rule 1',
      triggerType: 'invoice_overdue',
      actionType: 'draft_payment_reminder',
      enabled: false,
      requiresApproval: true,
    }).expect(403);

    // Admin creates disabled rule
    const created = await request(app).post('/api/automation/rules').set(hdr(adminTok)).send({
      name: 'Overdue Invoice Draft',
      triggerType: 'invoice_overdue',
      actionType: 'draft_payment_reminder',
      enabled: false,
      requiresApproval: true,
    }).expect(201);
    const ruleId = created.body.data.id as string;

    // Manager can read
    const list = await request(app).get('/api/automation/rules').set(hdr(mgrTok)).expect(200);
    expect(list.body.data.items.some((r: { id: string }) => r.id === ruleId)).toBe(true);

    // Admin updates & deletes
    const updated = await request(app).patch(`/api/automation/rules/${ruleId}`).set(hdr(adminTok)).send({ enabled: true }).expect(200);
    expect(updated.body.data.enabled).toBe(true);

    await request(app).delete(`/api/automation/rules/${ruleId}`).set(hdr(mgrTok)).expect(403);
    await request(app).delete(`/api/automation/rules/${ruleId}`).set(hdr(adminTok)).expect(204);

    // Audit logs recorded
    const audit = await adminDb().collection(`organizations/${orgA}/audit_logs`).get();
    expect(audit.docs.some((d) => d.data().action === 'automation_rule.create')).toBe(true);
    expect(audit.docs.some((d) => d.data().action === 'automation_rule.delete')).toBe(true);
  });
});
