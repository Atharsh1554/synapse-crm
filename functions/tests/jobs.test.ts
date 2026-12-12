import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  runDailyBriefingJob,
  runNotificationCleanupJob,
  runOverdueInvoiceJob,
  runPendingApprovalRemindersJob,
  runTaskDeadlineRemindersJob,
  runUpcomingMeetingRemindersJob,
} from '../src/jobs.js';

describe('Cloud Functions scheduled jobs (Firestore emulator)', () => {
  let db: FirebaseFirestore.Firestore;
  const orgId = `org_fn_${Date.now()}`;

  beforeAll(async () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      throw new Error('Run inside Firestore emulator');
    }
    if (!getApps().length) initializeApp({ projectId: 'synapse-rules-test' });
    db = getFirestore();

    const orgRef = db.collection('organizations').doc(orgId);
    await orgRef.set({ name: 'Functions Org', ownerUid: 'u_owner' });
    await orgRef.collection('members').doc('u_owner').set({ uid: 'u_owner', role: 'owner' });

    await orgRef.collection('invoices').doc('inv_1').set({
      invoiceNumber: 'INV-FN-1',
      status: 'sent',
      dueDate: '2020-01-01T00:00:00.000Z',
      totalAmount: 500,
      amountPaid: 0,
    });
    await orgRef.collection('meetings').doc('mtg_1').set({
      title: 'Upcoming Call',
      status: 'scheduled',
      startTime: new Date(Date.now() + 10 * 60_000).toISOString(),
      createdBy: 'u_owner',
    });
    await orgRef.collection('tasks').doc('task_1').set({
      title: 'Due Today',
      status: 'todo',
      dueDate: new Date(Date.now() + 2 * 3_600_000).toISOString(),
      assigneeUid: 'u_owner',
    });
    await orgRef.collection('approvals').doc('app_1').set({
      actionType: 'send_email',
      status: 'PENDING',
      reason: 'Awaiting review',
    });
    await orgRef.collection('notifications').doc('old_read').set({
      userId: 'u_owner',
      read: true,
      readAt: '2020-01-01T00:00:00.000Z',
    });
  });

  it('executes scheduled jobs idempotently without duplicating briefings or notifications', async () => {
    const b1 = await runDailyBriefingJob(db, '2026-12-12');
    expect(b1.briefingsCreated).toBeGreaterThanOrEqual(1);
    const b2 = await runDailyBriefingJob(db, '2026-12-12');
    expect(b2.briefingsCreated).toBe(0);

    const o1 = await runOverdueInvoiceJob(db);
    expect(o1.markedOverdue).toBeGreaterThanOrEqual(1);
    const o2 = await runOverdueInvoiceJob(db);
    expect(o2.markedOverdue).toBe(0);

    const m1 = await runUpcomingMeetingRemindersJob(db);
    expect(m1.remindersSent).toBeGreaterThanOrEqual(1);
    const m2 = await runUpcomingMeetingRemindersJob(db);
    expect(m2.remindersSent).toBe(0);

    const t1 = await runTaskDeadlineRemindersJob(db);
    expect(t1.remindersSent).toBeGreaterThanOrEqual(1);
    const t2 = await runTaskDeadlineRemindersJob(db);
    expect(t2.remindersSent).toBe(0);

    const a1 = await runPendingApprovalRemindersJob(db);
    expect(a1.remindersSent).toBeGreaterThanOrEqual(1);
    const a2 = await runPendingApprovalRemindersJob(db);
    expect(a2.remindersSent).toBe(0);

    const c1 = await runNotificationCleanupJob(db, 30);
    expect(c1.deletedCount).toBeGreaterThanOrEqual(1);
  });
});
