import type { Firestore } from 'firebase-admin/firestore';
import type { TenantContext } from '../auth/tenant.guard.js';
import { ValidationError } from '../common/errors.js';
import { tsToIso } from '../firebase/firestore.base.js';

export interface AnalyticsRange {
  startDate?: string;
  endDate?: string;
}

export interface AnalyticsTrendPoint {
  period: string;
  revenueCollected: number;
  newCustomers: number;
  newLeads: number;
}

export interface AnalyticsSummary {
  source: 'firestore';
  calculatedBy: 'backend';
  dateRange: { startDate: string; endDate: string };
  dataCompleteness: {
    complete: boolean;
    truncatedCollections: string[];
  };
  actuals: {
    totalCustomers: number;
    newCustomers: number;
    totalLeads: number;
    convertedLeads: number;
    leadConversionRatePercent: number;
    totalInvoiceValue: number;
    paidInvoiceTotal: number;
    pendingInvoiceTotal: number;
    overdueInvoiceCount: number;
    overdueInvoiceTotal: number;
    revenueCollected: number;
    outstandingPayments: number;
    tasksCompleted: number;
    tasksPending: number;
    upcomingMeetings: number;
  };
  estimates: {
    openPipelineValue: number;
  };
  trends: {
    monthly: AnalyticsTrendPoint[];
    weekly: AnalyticsTrendPoint[];
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function weekKey(iso: string): string {
  const d = new Date(iso);
  const start = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const diffDays = Math.floor((d.getTime() - start.getTime()) / 86_400_000);
  const week = Math.ceil((diffDays + start.getUTCDay() + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export class AnalyticsService {
  constructor(private readonly db: Firestore) {}

  async getSummary(ctx: TenantContext, range: AnalyticsRange = {}): Promise<AnalyticsSummary> {
    return this.computeForOrg(ctx.orgId, range);
  }

  async computeForOrg(orgId: string, range: AnalyticsRange = {}): Promise<AnalyticsSummary> {
    const endDate = range.endDate ?? new Date().toISOString();
    const startDate = range.startDate ?? new Date(Date.now() - 90 * 86_400_000).toISOString();

    const startMs = new Date(startDate).getTime();
    const endMs = new Date(endDate).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
      throw new ValidationError('Invalid analytics date range');
    }

    const orgRef = this.db.collection('organizations').doc(orgId);
    const readBounded = async (name: string) => {
      const col = orgRef.collection(name);
      const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
      let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
      let truncated = false;
      for (let page = 0; page < 5; page++) {
        let q = col.limit(500);
        if (last) q = q.startAfter(last);
        const snap = await q.get();
        docs.push(...snap.docs);
        if (snap.docs.length < 500) break;
        last = snap.docs[snap.docs.length - 1];
        if (page === 4) truncated = true;
      }
      return { docs, size: docs.length, truncated };
    };

    const [custSnap, leadSnap, invSnap, paySnap, taskSnap, mtgSnap] = await Promise.all([
      readBounded('customers'),
      readBounded('leads'),
      readBounded('invoices'),
      readBounded('payments'),
      readBounded('tasks'),
      readBounded('meetings'),
    ]);

    const truncatedCollections = [
      custSnap.truncated ? 'customers' : null,
      leadSnap.truncated ? 'leads' : null,
      invSnap.truncated ? 'invoices' : null,
      paySnap.truncated ? 'payments' : null,
      taskSnap.truncated ? 'tasks' : null,
      mtgSnap.truncated ? 'meetings' : null,
    ].filter((x): x is string => Boolean(x));

    const inRange = (iso: string) => {
      const t = new Date(iso).getTime();
      return t >= startMs && t <= endMs;
    };

    const nowMs = Date.now();
    const monthlyMap = new Map<string, AnalyticsTrendPoint>();
    const weeklyMap = new Map<string, AnalyticsTrendPoint>();
    const ensureBucket = (map: Map<string, AnalyticsTrendPoint>, key: string) => {
      let b = map.get(key);
      if (!b) {
        b = { period: key, revenueCollected: 0, newCustomers: 0, newLeads: 0 };
        map.set(key, b);
      }
      return b;
    };

    let newCustomers = 0;
    for (const d of custSnap.docs) {
      const createdAt = tsToIso(d.data().createdAt);
      if (inRange(createdAt)) {
        newCustomers++;
        ensureBucket(monthlyMap, createdAt.slice(0, 7)).newCustomers++;
        ensureBucket(weeklyMap, weekKey(createdAt)).newCustomers++;
      }
    }

    let convertedLeads = 0;
    let openPipelineValue = 0;
    for (const d of leadSnap.docs) {
      const data = d.data();
      const createdAt = tsToIso(data.createdAt);
      if (inRange(createdAt)) {
        ensureBucket(monthlyMap, createdAt.slice(0, 7)).newLeads++;
        ensureBucket(weeklyMap, weekKey(createdAt)).newLeads++;
      }
      if (data.convertedCustomerId || data.status === 'won') {
        convertedLeads++;
      } else if (data.status !== 'lost') {
        openPipelineValue += Number(data.estimatedValue ?? 0);
      }
    }

    let totalInvoiceValue = 0;
    let paidInvoiceTotal = 0;
    let pendingInvoiceTotal = 0;
    let overdueInvoiceCount = 0;
    let overdueInvoiceTotal = 0;
    let outstandingPayments = 0;

    for (const d of invSnap.docs) {
      const data = d.data();
      if (data.status === 'cancelled') continue;
      const total = Number(data.totalAmount ?? 0);
      const paid = Number(data.amountPaid ?? 0);
      const remaining = Math.max(0, total - paid);
      totalInvoiceValue += total;
      outstandingPayments += remaining;

      if (data.status === 'paid') {
        paidInvoiceTotal += total;
      } else {
        pendingInvoiceTotal += remaining;
      }

      const isOverdue =
        data.status === 'overdue' ||
        (data.status !== 'paid' && data.dueDate && new Date(data.dueDate).getTime() < nowMs && remaining > 0);
      if (isOverdue) {
        overdueInvoiceCount++;
        overdueInvoiceTotal += remaining;
      }
    }

    let revenueCollected = 0;
    for (const d of paySnap.docs) {
      const data = d.data();
      const paidAt = typeof data.paidAt === 'string' ? data.paidAt : tsToIso(data.createdAt);
      if (inRange(paidAt)) {
        const amt = Number(data.amount ?? 0);
        revenueCollected += amt;
        ensureBucket(monthlyMap, paidAt.slice(0, 7)).revenueCollected += amt;
        ensureBucket(weeklyMap, weekKey(paidAt)).revenueCollected += amt;
      }
    }

    let tasksCompleted = 0;
    let tasksPending = 0;
    for (const d of taskSnap.docs) {
      if (d.data().status === 'done') tasksCompleted++;
      else tasksPending++;
    }

    let upcomingMeetings = 0;
    for (const d of mtgSnap.docs) {
      const data = d.data();
      if (
        (data.status === 'scheduled' || data.status === 'rescheduled') &&
        new Date(data.startTime).getTime() >= nowMs
      ) {
        upcomingMeetings++;
      }
    }

    const totalLeads = leadSnap.size;
    const leadConversionRatePercent = totalLeads > 0 ? round2((convertedLeads / totalLeads) * 100) : 0;

    const sortTrends = (map: Map<string, AnalyticsTrendPoint>) =>
      [...map.values()]
        .sort((a, b) => a.period.localeCompare(b.period))
        .map((t) => ({ ...t, revenueCollected: round2(t.revenueCollected) }));

    return {
      source: 'firestore',
      calculatedBy: 'backend',
      dateRange: { startDate, endDate },
      dataCompleteness: {
        complete: truncatedCollections.length === 0,
        truncatedCollections,
      },
      actuals: {
        totalCustomers: custSnap.size,
        newCustomers,
        totalLeads,
        convertedLeads,
        leadConversionRatePercent,
        totalInvoiceValue: round2(totalInvoiceValue),
        paidInvoiceTotal: round2(paidInvoiceTotal),
        pendingInvoiceTotal: round2(pendingInvoiceTotal),
        overdueInvoiceCount,
        overdueInvoiceTotal: round2(overdueInvoiceTotal),
        revenueCollected: round2(revenueCollected),
        outstandingPayments: round2(outstandingPayments),
        tasksCompleted,
        tasksPending,
        upcomingMeetings,
      },
      estimates: {
        openPipelineValue: round2(openPipelineValue),
      },
      trends: {
        monthly: sortTrends(monthlyMap),
        weekly: sortTrends(weeklyMap),
      },
    };
  }
}
