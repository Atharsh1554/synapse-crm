import { createHash } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ConflictError } from '../common/errors.js';
import { parse } from '../common/validate.js';
import { orgIdSchema } from '../schemas/common.schema.js';

export interface AiIdempotencyRecord<T = unknown> {
  status: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
  orgId: string;
  userId: string;
  response?: T;
  error?: string;
}

export interface AiIdempotencyRepository {
  acquire<T = unknown>(
    orgId: string,
    userId: string,
    idempotencyKey: string,
    staleAfterMs?: number,
  ): Promise<{ state: 'acquired' } | { state: 'completed'; response: T }>;
  complete<T = unknown>(orgId: string, userId: string, idempotencyKey: string, response: T): Promise<void>;
  fail(orgId: string, userId: string, idempotencyKey: string, error: string): Promise<void>;
}

export class FirestoreAiIdempotencyRepository implements AiIdempotencyRepository {
  constructor(private readonly db: Firestore) {}

  private docRef(orgId: string, userId: string, key: string) {
    const validOrgId = parse(orgIdSchema, orgId);
    const hash = createHash('sha256').update(`${userId}:${key}`).digest('hex');
    return this.db.collection('organizations').doc(validOrgId).collection('ai_idempotency').doc(hash);
  }

  async acquire<T = unknown>(
    orgId: string,
    userId: string,
    idempotencyKey: string,
    staleAfterMs = 60_000,
  ): Promise<{ state: 'acquired' } | { state: 'completed'; response: T }> {
    const validOrgId = parse(orgIdSchema, orgId);
    const ref = this.docRef(validOrgId, userId, idempotencyKey);
    const nowMs = Date.now();

    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) {
        const data = snap.data()!;
        if (data.status === 'COMPLETED' && data.response !== undefined) {
          return { state: 'completed' as const, response: data.response as T };
        }
        if (data.status === 'IN_PROGRESS' && typeof data.staleAtMs === 'number' && data.staleAtMs > nowMs) {
          throw new ConflictError('A chat request with this idempotencyKey is already in progress');
        }
      }

      tx.set(ref, {
        status: 'IN_PROGRESS',
        orgId: validOrgId,
        userId,
        staleAtMs: nowMs + staleAfterMs,
        updatedAt: FieldValue.serverTimestamp(),
        ...(snap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
      });

      return { state: 'acquired' as const };
    });
  }

  async complete<T = unknown>(orgId: string, userId: string, idempotencyKey: string, response: T): Promise<void> {
    const ref = this.docRef(orgId, userId, idempotencyKey);
    await ref.set(
      {
        status: 'COMPLETED',
        response,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  async fail(orgId: string, userId: string, idempotencyKey: string, error: string): Promise<void> {
    const ref = this.docRef(orgId, userId, idempotencyKey);
    await ref.set(
      {
        status: 'FAILED',
        error,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }
}
