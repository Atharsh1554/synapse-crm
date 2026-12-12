import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  FirestoreAgentLogRepository,
  FirestoreAiConversationRepository,
  FirestoreApprovalRepository,
  FirestoreIntegrationRepository,
} from '../../src/firebase/firestore.ai.repository.js';
import {
  FirestoreCustomerRepository,
  FirestoreInvoiceRepository,
  FirestoreLeadRepository,
  FirestoreNotificationRepository,
} from '../../src/firebase/firestore.crm.repository.js';

describe('CRM & AI Firestore Repositories (emulator)', () => {
  let customers: FirestoreCustomerRepository;
  let leads: FirestoreLeadRepository;
  let invoices: FirestoreInvoiceRepository;
  let notifications: FirestoreNotificationRepository;
  let integrations: FirestoreIntegrationRepository;
  let conversations: FirestoreAiConversationRepository;
  let agentLogs: FirestoreAgentLogRepository;
  let approvals: FirestoreApprovalRepository;

  beforeAll(() => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
    if (!getApps().length) initializeApp({ projectId: 'synapse-rules-test' });
    const db = getFirestore();
    customers = new FirestoreCustomerRepository(db);
    leads = new FirestoreLeadRepository(db);
    invoices = new FirestoreInvoiceRepository(db);
    notifications = new FirestoreNotificationRepository(db);
    integrations = new FirestoreIntegrationRepository(db);
    conversations = new FirestoreAiConversationRepository(db);
    agentLogs = new FirestoreAgentLogRepository(db);
    approvals = new FirestoreApprovalRepository(db);
  });

  it('creates customers, prevents duplicates, handles pagination and concurrent updates', async () => {
    const orgId = `org_cust_${Date.now()}`;
    const c1 = await customers.create(orgId, 'u1', { name: 'A1', email: 'a1@test.com', status: 'active', tags: [] });
    await customers.create(orgId, 'u1', { name: 'A2', email: 'a2@test.com', status: 'active', tags: [] });
    await customers.create(orgId, 'u1', { name: 'A3', email: 'a3@test.com', status: 'vip', tags: [] });

    // Duplicate email rejected
    await expect(
      customers.create(orgId, 'u1', { name: 'Dup', email: 'a1@test.com', status: 'active', tags: [] }),
    ).rejects.toThrow(/already exists/i);

    // Cross-org isolation: orgB cannot see orgA customer
    expect(await customers.getById(`other_${orgId}`, c1.id)).toBeNull();

    // Pagination boundaries
    const page1 = await customers.list(orgId, { limit: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();
    const page2 = await customers.list(orgId, { limit: 2, cursor: page1.nextCursor! });
    expect(page2.items).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();

    // Concurrent update guard
    const updated = await customers.update(orgId, c1.id, { name: 'A1-v2' }, 1);
    expect(updated.version).toBe(2);
    await expect(customers.update(orgId, c1.id, { name: 'stale' }, 1)).rejects.toThrow(/concurrently/i);

    // Missing document
    await expect(customers.update(orgId, 'missing_id', { name: 'nope' })).rejects.toThrow(/not found/i);
  });

  it('converts a lead to a customer atomically and prevents double conversion', async () => {
    const orgId = `org_lead_${Date.now()}`;
    const lead = await leads.create(orgId, 'u1', {
      name: 'Priya',
      email: 'priya@lumina.ai',
      source: 'web',
      status: 'qualified',
      priority: 'high',
      estimatedValue: 12000,
    });

    const { lead: converted, customer } = await leads.convertToCustomer(orgId, lead.id, 'u1');
    expect(converted.status).toBe('won');
    expect(converted.convertedCustomerId).toBe(customer.id);
    expect(customer.email).toBe('priya@lumina.ai');

    await expect(leads.convertToCustomer(orgId, lead.id, 'u1')).rejects.toThrow(/already been converted/i);
  });

  it('calculates invoice totals server-side and records payments transactionally', async () => {
    const orgId = `org_inv_${Date.now()}`;
    const cust = await customers.create(orgId, 'u1', {
      name: 'Billing Co',
      email: 'bill@co.com',
      status: 'active',
      tags: [],
    });

    const inv = await invoices.create(orgId, 'u1', {
      customerId: cust.id,
      invoiceNumber: 'INV-100',
      lineItems: [{ description: 'Consulting', quantity: 2, unitPrice: 500 }],
      taxRatePercent: 10,
      discountAmount: 100,
      currency: 'USD',
      dueDate: '2026-12-31T00:00:00.000Z',
    });

    // (1000 - 100) = 900 + 10% tax (90) = 990
    expect(inv.subtotal).toBe(1000);
    expect(inv.taxAmount).toBe(90);
    expect(inv.totalAmount).toBe(990);

    // Duplicate invoiceNumber rejected
    await expect(
      invoices.create(orgId, 'u1', {
        customerId: cust.id,
        invoiceNumber: 'INV-100',
        lineItems: [{ description: 'X', quantity: 1, unitPrice: 10 }],
        taxRatePercent: 0,
        discountAmount: 0,
        currency: 'USD',
        dueDate: '2026-12-31T00:00:00.000Z',
      }),
    ).rejects.toThrow(/already exists/i);

    const { invoice: paidInv, payment } = await invoices.recordPayment(orgId, 'u1', {
      invoiceId: inv.id,
      amount: 990,
      currency: 'USD',
      method: 'bank_transfer',
    });
    expect(paidInv.status).toBe('paid');
    expect(paidInv.amountPaid).toBe(990);
    expect(payment.invoiceId).toBe(inv.id);
  });

  it('enforces approval idempotency, transitions, and expiration', async () => {
    const orgId = `org_app_${Date.now()}`;
    const future = new Date(Date.now() + 60_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();

    const app = await approvals.create(orgId, 'u1', {
      agentName: 'email.agent',
      actionType: 'send_email',
      idempotencyKey: 'idem-key-0001',
      payload: { to: 'a@b.com' },
      reason: 'Send email',
      expiresAt: future,
    });

    await expect(
      approvals.create(orgId, 'u1', {
        agentName: 'email.agent',
        actionType: 'send_email',
        idempotencyKey: 'idem-key-0001',
        payload: { to: 'a@b.com' },
        reason: 'Dup',
        expiresAt: future,
      }),
    ).rejects.toThrow(/Duplicate/i);

    const approved = await approvals.transition(orgId, app.id, 'PENDING', 'APPROVED', 'admin1');
    expect(approved.status).toBe('APPROVED');
    const executing = await approvals.transition(orgId, app.id, 'APPROVED', 'EXECUTING', 'system');
    expect(executing.status).toBe('EXECUTING');
    const completed = await approvals.transition(orgId, app.id, 'EXECUTING', 'COMPLETED', 'system');
    expect(completed.status).toBe('COMPLETED');

    // Expired approval cannot be approved
    const expiredApp = await approvals.create(orgId, 'u1', {
      agentName: 'email.agent',
      actionType: 'send_email',
      idempotencyKey: 'idem-key-0002',
      payload: {},
      reason: 'Old',
      expiresAt: past,
    });
    await expect(approvals.transition(orgId, expiredApp.id, 'PENDING', 'APPROVED', 'admin1')).rejects.toThrow(
      /expired/i,
    );
  });

  it('strips integration secrets in public views and logs AI conversations/runs/notifications', async () => {
    const orgId = `org_ai_${Date.now()}`;
    const pub = await integrations.upsert(orgId, 'u1', {
      provider: 'gmail',
      accountEmail: 'ops@acme.com',
      scopes: ['gmail.readonly'],
      status: 'connected',
      encryptedRefreshToken: 'super-secret-encrypted-token',
    });
    expect((pub as Record<string, unknown>).encryptedRefreshToken).toBeUndefined();

    const list = await integrations.listPublic(orgId);
    expect(list).toHaveLength(1);
    expect((list[0] as unknown as Record<string, unknown>).encryptedRefreshToken).toBeUndefined();

    const conv = await conversations.createConversation(orgId, 'u1', { userId: 'u1', title: 'Daily check' });
    await conversations.addMessage(orgId, conv.id, 'u1', { role: 'user', content: 'Show overdue invoices' });
    const msgs = await conversations.listMessages(orgId, conv.id);
    expect(msgs.items).toHaveLength(1);

    const run = await agentLogs.createRun(orgId, 'u1', {
      conversationId: conv.id,
      userId: 'u1',
      userPrompt: 'Show overdue invoices',
      status: 'running',
      totalTokens: 100,
      estimatedCostUsd: 0.001,
    });
    const done = await agentLogs.updateRunStatus(orgId, run.id, 'completed');
    expect(done.status).toBe('completed');

    const notif = await notifications.create(orgId, 'system', {
      userId: 'u1',
      type: 'agent_completed',
      title: 'Done',
      body: 'Report ready',
    });
    const readNotif = await notifications.markRead(orgId, 'u1', notif.id);
    expect(readNotif.read).toBe(true);
  });
});
