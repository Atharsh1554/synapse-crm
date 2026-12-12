import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { parse } from '../common/validate.js';
import { orgIdSchema } from '../schemas/common.schema.js';
import type { AiUsageRecordInput, DailyUsageSummary, UsageRepository } from '../ai/usage/usage.service.js';

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export class FirestoreUsageRepository implements UsageRepository {
  constructor(private readonly db: Firestore) {}

  async record(input: AiUsageRecordInput): Promise<void> {
    const orgId = parse(orgIdSchema, input.orgId);
    const date = todayKey();
    const orgRef = this.db.collection('organizations').doc(orgId);
    const logRef = orgRef.collection('ai_usage').doc();
    const dailyRef = orgRef.collection('ai_usage_daily').doc(date);
    const userDailyRef = dailyRef.collection('users').doc(input.userId);

    const tokens = input.totalTokens ?? 0;
    const cost = input.estimatedCostUsd ?? 0;

    await this.db.runTransaction(async (tx) => {
      tx.set(logRef, {
        ...input,
        orgId,
        date,
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.set(
        dailyRef,
        {
          date,
          orgTokens: FieldValue.increment(tokens),
          orgCostUsd: FieldValue.increment(cost),
          requestCount: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      tx.set(
        userDailyRef,
        {
          userId: input.userId,
          tokens: FieldValue.increment(tokens),
          requestCount: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    });
  }

  async getDailySummary(orgId: string, userId: string, dateKey = todayKey()): Promise<DailyUsageSummary> {
    const validOrgId = parse(orgIdSchema, orgId);
    const dailyRef = this.db.collection('organizations').doc(validOrgId).collection('ai_usage_daily').doc(dateKey);
    const userRef = dailyRef.collection('users').doc(userId);
    const [dailySnap, userSnap] = await Promise.all([dailyRef.get(), userRef.get()]);

    const d = dailySnap.exists ? dailySnap.data()! : {};
    const u = userSnap.exists ? userSnap.data()! : {};
    return {
      date: dateKey,
      orgTokens: typeof d.orgTokens === 'number' ? d.orgTokens : 0,
      orgCostUsd: typeof d.orgCostUsd === 'number' ? Math.round(d.orgCostUsd * 1_000_000) / 1_000_000 : 0,
      requestCount: typeof d.requestCount === 'number' ? d.requestCount : 0,
      userTokens: typeof u.tokens === 'number' ? u.tokens : 0,
    };
  }
}
