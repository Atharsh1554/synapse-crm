import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  runDailyBriefingJob,
  runNotificationCleanupJob,
  runOverdueInvoiceJob,
  runPendingApprovalRemindersJob,
  runTaskDeadlineRemindersJob,
  runUpcomingMeetingRemindersJob,
} from './jobs.js';

function db() {
  if (!getApps().length) initializeApp();
  return getFirestore();
}

export const dailyBusinessBriefings = onSchedule('0 8 * * *', async () => {
  await runDailyBriefingJob(db());
});

export const detectOverdueInvoices = onSchedule('0 9 * * *', async () => {
  await runOverdueInvoiceJob(db());
});

export const upcomingMeetingReminders = onSchedule('*/15 * * * *', async () => {
  await runUpcomingMeetingRemindersJob(db());
});

export const taskDeadlineReminders = onSchedule('30 8 * * *', async () => {
  await runTaskDeadlineRemindersJob(db());
});

export const pendingApprovalReminders = onSchedule('0 */6 * * *', async () => {
  await runPendingApprovalRemindersJob(db());
});

export const cleanupOldNotifications = onSchedule('0 3 * * *', async () => {
  await runNotificationCleanupJob(db());
});
