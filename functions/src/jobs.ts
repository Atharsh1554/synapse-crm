import { FieldValue, type Firestore } from 'firebase-admin/firestore';

async function createIdempotentNotification(
  db: Firestore,
  orgId: string,
  input: {
    userId: string;
    type: string;
    title: string;
    body: string;
    dedupeKey: string;
    linkPath?: string;
  },
): Promise<boolean> {
  const ref = db
    .collection('organizations')
    .doc(orgId)
    .collection('notifications')
    .doc(`${input.userId}_${input.dedupeKey}`);

  let created = false;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      const now = FieldValue.serverTimestamp();
      tx.set(ref, {
        ...input,
        read: false,
        readAt: null,
        orgId,
        createdBy: 'system:cloud-function',
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      created = true;
    }
  });
  return created;
}

async function listOrgIds(db: Firestore, limit = 100): Promise<string[]> {
  const snap = await db.collection('organizations').limit(limit).get();
  return snap.docs.map((d) => d.id);
}

export async function runDailyBriefingJob(db: Firestore, dateKey = new Date().toISOString().slice(0, 10)) {
  const orgIds = await listOrgIds(db);
  let briefingsCreated = 0;

  for (const orgId of orgIds) {
    const orgRef = db.collection('organizations').doc(orgId);
    const briefRef = orgRef.collection('daily_briefings').doc(dateKey);
    const existing = await briefRef.get();
    if (existing.exists) continue;

    const [invSnap, taskSnap, mtgSnap, membersSnap] = await Promise.all([
      orgRef.collection('invoices').where('status', '==', 'overdue').limit(100).get(),
      orgRef.collection('tasks').where('status', 'in', ['todo', 'in_progress']).limit(100).get(),
      orgRef.collection('meetings').where('status', '==', 'scheduled').limit(50).get(),
      orgRef.collection('members').where('role', 'in', ['owner', 'admin']).limit(10).get(),
    ]);

    const overdueCount = invSnap.size;
    const pendingTasks = taskSnap.size;
    const todaysMeetings = mtgSnap.docs.filter((d) => String(d.data().startTime ?? '').startsWith(dateKey)).length;
    const summary = `Daily briefing (${dateKey}): ${todaysMeetings} meeting(s) today, ${overdueCount} overdue invoice(s), ${pendingTasks} pending task(s).`;

    await db.runTransaction(async (tx) => {
      if (!(await tx.get(briefRef)).exists) {
        tx.set(briefRef, {
          orgId,
          date: dateKey,
          source: 'firestore',
          summary,
          metrics: { todaysMeetings, overdueInvoices: overdueCount, pendingTasks },
          risks: overdueCount > 0 ? [`${overdueCount} overdue invoice(s) require follow-up.`] : [],
          createdBy: 'system:cloud-function',
          createdAt: FieldValue.serverTimestamp(),
        });
        briefingsCreated++;
      }
    });

    for (const m of membersSnap.docs) {
      await createIdempotentNotification(db, orgId, {
        userId: m.id,
        type: 'daily_briefing',
        title: `Daily Briefing — ${dateKey}`,
        body: summary,
        dedupeKey: `briefing_${dateKey}`,
        linkPath: '/analytics',
      });
    }
  }
  return { orgsProcessed: orgIds.length, briefingsCreated };
}

export async function runOverdueInvoiceJob(db: Firestore, nowIso = new Date().toISOString()) {
  const orgIds = await listOrgIds(db);
  const dateKey = nowIso.slice(0, 10);
  let markedOverdue = 0;

  for (const orgId of orgIds) {
    const orgRef = db.collection('organizations').doc(orgId);
    const invSnap = await orgRef
      .collection('invoices')
      .where('status', 'in', ['draft', 'sent'])
      .limit(100)
      .get();

    const managers = await orgRef
      .collection('members')
      .where('role', 'in', ['owner', 'admin', 'manager'])
      .limit(10)
      .get();

    for (const d of invSnap.docs) {
      const inv = d.data();
      if (inv.dueDate && String(inv.dueDate) < nowIso && Number(inv.amountPaid ?? 0) < Number(inv.totalAmount ?? 0)) {
        await d.ref.update({ status: 'overdue', updatedAt: FieldValue.serverTimestamp() });
        markedOverdue++;
        for (const m of managers.docs) {
          await createIdempotentNotification(db, orgId, {
            userId: m.id,
            type: 'invoice_overdue',
            title: `Invoice Overdue: ${inv.invoiceNumber}`,
            body: `Invoice ${inv.invoiceNumber} is past due.`,
            dedupeKey: `overdue_${d.id}_${dateKey}`,
            linkPath: '/invoices',
          });
        }
      }
    }
  }
  return { markedOverdue };
}

export async function runUpcomingMeetingRemindersJob(db: Firestore, nowMs = Date.now()) {
  const orgIds = await listOrgIds(db);
  const windowEndIso = new Date(nowMs + 30 * 60_000).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  let remindersSent = 0;

  for (const orgId of orgIds) {
    const orgRef = db.collection('organizations').doc(orgId);
    const snap = await orgRef
      .collection('meetings')
      .where('status', '==', 'scheduled')
      .where('startTime', '>=', nowIso)
      .where('startTime', '<=', windowEndIso)
      .limit(50)
      .get();

    for (const d of snap.docs) {
      const m = d.data();
      const targetUid = String(m.createdBy ?? '');
      if (!targetUid) continue;
      const created = await createIdempotentNotification(db, orgId, {
        userId: targetUid,
        type: 'meeting_reminder',
        title: `Upcoming Meeting: ${m.title}`,
        body: `Starts at ${m.startTime}`,
        dedupeKey: `mtg_rem_${d.id}`,
        linkPath: '/meetings',
      });
      if (created) remindersSent++;
    }
  }
  return { remindersSent };
}

export async function runTaskDeadlineRemindersJob(db: Firestore, nowMs = Date.now()) {
  const orgIds = await listOrgIds(db);
  const dateKey = new Date(nowMs).toISOString().slice(0, 10);
  const tomorrowIso = new Date(nowMs + 86_400_000).toISOString();
  let remindersSent = 0;

  for (const orgId of orgIds) {
    const snap = await db
      .collection('organizations')
      .doc(orgId)
      .collection('tasks')
      .where('status', 'in', ['todo', 'in_progress'])
      .limit(100)
      .get();

    for (const d of snap.docs) {
      const t = d.data();
      if (!t.dueDate || String(t.dueDate) > tomorrowIso) continue;
      const uid = String(t.assigneeUid ?? t.createdBy ?? '');
      if (!uid) continue;
      const created = await createIdempotentNotification(db, orgId, {
        userId: uid,
        type: 'task_deadline',
        title: `Task Due Soon: ${t.title}`,
        body: `Due ${t.dueDate}`,
        dedupeKey: `task_due_${d.id}_${dateKey}`,
        linkPath: '/tasks',
      });
      if (created) remindersSent++;
    }
  }
  return { remindersSent };
}

export async function runPendingApprovalRemindersJob(db: Firestore, nowMs = Date.now()) {
  const orgIds = await listOrgIds(db);
  const dateKey = new Date(nowMs).toISOString().slice(0, 10);
  let remindersSent = 0;

  for (const orgId of orgIds) {
    const orgRef = db.collection('organizations').doc(orgId);
    const pendingSnap = await orgRef
      .collection('approvals')
      .where('status', '==', 'PENDING')
      .limit(50)
      .get();

    if (pendingSnap.empty) continue;
    const managers = await orgRef
      .collection('members')
      .where('role', 'in', ['owner', 'admin', 'manager'])
      .limit(10)
      .get();

    for (const a of pendingSnap.docs) {
      for (const m of managers.docs) {
        const created = await createIdempotentNotification(db, orgId, {
          userId: m.id,
          type: 'approval_pending',
          title: `Pending Approval: ${a.data().actionType}`,
          body: String(a.data().reason ?? 'Action awaiting review'),
          dedupeKey: `app_rem_${a.id}_${dateKey}`,
          linkPath: '/automation',
        });
        if (created) remindersSent++;
      }
    }
  }
  return { remindersSent };
}

export async function runNotificationCleanupJob(db: Firestore, retentionDays = 30) {
  const orgIds = await listOrgIds(db);
  const cutoffIso = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
  let deletedCount = 0;

  for (const orgId of orgIds) {
    const snap = await db
      .collection('organizations')
      .doc(orgId)
      .collection('notifications')
      .where('read', '==', true)
      .where('readAt', '<=', cutoffIso)
      .limit(100)
      .get();

    if (snap.empty) continue;
    const batch = db.batch();
    for (const d of snap.docs) batch.delete(d.ref);
    await batch.commit();
    deletedCount += snap.size;
  }
  return { deletedCount };
}
