import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { TenantContext } from '../auth/tenant.guard.js';
import { NotFoundError } from '../common/errors.js';
import { parse } from '../common/validate.js';
import { tsToIso } from '../firebase/firestore.base.js';
import { orgIdSchema, paginationQuerySchema, type PaginatedResult, type PaginationQuery } from '../schemas/common.schema.js';
import type { AnalyticsService } from './analytics.service.js';

export interface DailyBriefingDoc {
  id: string;
  orgId: string;
  date: string;
  source: 'firestore';
  dateRange: { startDate: string; endDate: string };
  summary: string;
  metrics: {
    todaysMeetings: number;
    overdueInvoices: number;
    overdueAmount: number;
    pendingTasks: number;
    newLeadsToday: number;
    revenueCollectedPeriod: number;
    estimatedPipelineValue: number;
  };
  risks: string[];
  createdBy: string;
  createdAt: string;
}

export class DailyBriefingService {
  constructor(
    private readonly db: Firestore,
    private readonly analytics: AnalyticsService,
  ) {}

  async getOrGenerateForDate(orgId: string, actorUid: string, dateKey = new Date().toISOString().slice(0, 10)): Promise<DailyBriefingDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const ref = this.db.collection('organizations').doc(validOrgId).collection('daily_briefings').doc(dateKey);

    const existing = await ref.get();
    if (existing.exists) {
      const d = existing.data()!;
      return {
        ...(d as Omit<DailyBriefingDoc, 'id' | 'createdAt'>),
        id: existing.id,
        createdAt: tsToIso(d.createdAt),
      };
    }

    const dayStart = `${dateKey}T00:00:00.000Z`;
    const dayEnd = `${dateKey}T23:59:59.999Z`;
    const summaryData = await this.analytics.computeForOrg(validOrgId, {
      startDate: new Date(Date.now() - 30 * 86_400_000).toISOString(),
      endDate: dayEnd,
    });

    const orgRef = this.db.collection('organizations').doc(validOrgId);
    const [mtgSnap, leadSnap] = await Promise.all([
      orgRef
        .collection('meetings')
        .where('startTime', '>=', dayStart)
        .where('startTime', '<=', dayEnd)
        .limit(50)
        .get(),
      orgRef.collection('leads').limit(100).get(),
    ]);

    const todaysMeetings = mtgSnap.docs.filter((d) => d.data().status !== 'cancelled').length;
    const newLeadsToday = leadSnap.docs.filter((d) => tsToIso(d.data().createdAt).startsWith(dateKey)).length;

    const risks: string[] = [];
    if (summaryData.actuals.overdueInvoiceCount > 0) {
      risks.push(
        `${summaryData.actuals.overdueInvoiceCount} overdue invoice(s) totaling $${summaryData.actuals.overdueInvoiceTotal.toLocaleString()}.`,
      );
    }
    if (summaryData.actuals.tasksPending > 10) {
      risks.push(`High pending task backlog (${summaryData.actuals.tasksPending} open tasks).`);
    }

    const summary =
      summaryData.actuals.totalCustomers === 0 && summaryData.actuals.totalLeads === 0
        ? `Daily briefing for ${dateKey}: No CRM activity recorded yet.`
        : `Daily briefing for ${dateKey}: ${todaysMeetings} meeting(s) today, ${summaryData.actuals.overdueInvoiceCount} overdue invoice(s) ($${summaryData.actuals.overdueInvoiceTotal.toLocaleString()}), ${summaryData.actuals.tasksPending} pending task(s), ${newLeadsToday} new lead(s) today. 30-day collected revenue: $${summaryData.actuals.revenueCollected.toLocaleString()} (estimated open pipeline: $${summaryData.estimates.openPipelineValue.toLocaleString()}).`;

    const payload = {
      orgId: validOrgId,
      date: dateKey,
      source: 'firestore' as const,
      dateRange: summaryData.dateRange,
      summary,
      metrics: {
        todaysMeetings,
        overdueInvoices: summaryData.actuals.overdueInvoiceCount,
        overdueAmount: summaryData.actuals.overdueInvoiceTotal,
        pendingTasks: summaryData.actuals.tasksPending,
        newLeadsToday,
        revenueCollectedPeriod: summaryData.actuals.revenueCollected,
        estimatedPipelineValue: summaryData.estimates.openPipelineValue,
      },
      risks,
      createdBy: actorUid,
      createdAt: FieldValue.serverTimestamp(),
    };

    // Transactional write-once guarantee prevents duplicate briefings for same org + date
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) {
        tx.set(ref, payload);
      }
    });

    const saved = await ref.get();
    const d = saved.data()!;
    return {
      ...(d as Omit<DailyBriefingDoc, 'id' | 'createdAt'>),
      id: saved.id,
      createdAt: tsToIso(d.createdAt),
    };
  }

  async list(ctx: TenantContext, query?: PaginationQuery): Promise<PaginatedResult<DailyBriefingDoc>> {
    const { limit, cursor } = parse(paginationQuerySchema, query ?? {});
    const colRef = this.db.collection('organizations').doc(ctx.orgId).collection('daily_briefings');
    let q = colRef.orderBy('date', 'desc').limit(limit + 1);
    if (cursor) {
      const cursorSnap = await colRef.doc(cursor).get();
      if (!cursorSnap.exists) throw new NotFoundError('Pagination cursor not found');
      q = q.startAfter(cursorSnap);
    }
    const snap = await q.get();
    const hasMore = snap.docs.length > limit;
    const docs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
    return {
      items: docs.map((doc) => {
        const d = doc.data();
        return {
          ...(d as Omit<DailyBriefingDoc, 'id' | 'createdAt'>),
          id: doc.id,
          createdAt: tsToIso(d.createdAt),
        };
      }),
      nextCursor: hasMore ? docs[docs.length - 1].id : null,
    };
  }
}
