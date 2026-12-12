import { FieldValue, type CollectionReference, type DocumentData, type Firestore, type Query, type Timestamp } from 'firebase-admin/firestore';
import type { z } from 'zod';
import { ConflictError, NotFoundError } from '../common/errors.js';
import { parse } from '../common/validate.js';
import { docIdSchema, orgIdSchema, paginationQuerySchema, type PaginatedResult, type PaginationQuery, type TenantScopedDoc } from '../schemas/common.schema.js';

export function tsToIso(value: unknown): string {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date(0).toISOString();
}

export function hydrateTenantDoc<T extends TenantScopedDoc>(id: string, orgId: string, data: DocumentData): T {
  return {
    ...(data as Omit<T, keyof TenantScopedDoc>),
    id,
    orgId,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
    createdBy: String(data.createdBy ?? ''),
    version: typeof data.version === 'number' ? data.version : 1,
  } as T;
}

export async function paginateQuery<T extends TenantScopedDoc>(
  baseQuery: Query,
  colRef: CollectionReference,
  orgId: string,
  rawQuery?: PaginationQuery,
): Promise<PaginatedResult<T>> {
  const { limit, cursor } = parse(paginationQuerySchema, rawQuery ?? {});
  let q = baseQuery.limit(limit + 1);

  if (cursor) {
    const cursorSnap = await colRef.doc(cursor).get();
    if (!cursorSnap.exists) {
      throw new NotFoundError('Pagination cursor not found');
    }
    q = q.startAfter(cursorSnap);
  }

  const snap = await q.get();
  const hasMore = snap.docs.length > limit;
  const pageDocs = hasMore ? snap.docs.slice(0, limit) : snap.docs;

  return {
    items: pageDocs.map((d) => hydrateTenantDoc<T>(d.id, orgId, d.data())),
    nextCursor: hasMore ? pageDocs[pageDocs.length - 1].id : null,
  };
}

/**
 * Shared tenant-scoped Firestore collection helper.
 * Eliminates duplicated CRUD, server timestamp, pagination, and optimistic locking logic.
 */
export class FirestoreOrgCollection<T extends TenantScopedDoc, TCreate, TUpdate> {
  constructor(
    protected readonly db: Firestore,
    protected readonly collectionName: string,
    private readonly createSchema: z.ZodType<TCreate>,
    private readonly updateSchema: z.ZodType<TUpdate>,
  ) {}

  protected col(orgId: string): CollectionReference {
    const validOrgId = parse(orgIdSchema, orgId);
    return this.db.collection('organizations').doc(validOrgId).collection(this.collectionName);
  }

  async create(orgId: string, actorUid: string, rawInput: TCreate, extraFields?: Record<string, unknown>): Promise<T> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(this.createSchema, rawInput);
    const ref = this.col(validOrgId).doc();
    const now = FieldValue.serverTimestamp();

    await ref.set({
      ...input,
      ...(extraFields ?? {}),
      orgId: validOrgId,
      createdBy: actorUid,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    const snap = await ref.get();
    return hydrateTenantDoc<T>(ref.id, validOrgId, snap.data()!);
  }

  async getById(orgId: string, id: string): Promise<T | null> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validId = parse(docIdSchema, id);
    const snap = await this.col(validOrgId).doc(validId).get();
    return snap.exists ? hydrateTenantDoc<T>(snap.id, validOrgId, snap.data()!) : null;
  }

  async list(orgId: string, query?: PaginationQuery): Promise<PaginatedResult<T>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.col(validOrgId);
    return paginateQuery<T>(colRef.orderBy('createdAt', 'desc'), colRef, validOrgId, query);
  }

  async update(orgId: string, id: string, rawPatch: TUpdate, expectedVersion?: number): Promise<T> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validId = parse(docIdSchema, id);
    const patch = parse(this.updateSchema, rawPatch);
    const ref = this.col(validOrgId).doc(validId);

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new NotFoundError(`${this.collectionName} record not found`);
      const currentVersion = typeof snap.data()!.version === 'number' ? snap.data()!.version : 1;
      if (expectedVersion !== undefined && currentVersion !== expectedVersion) {
        throw new ConflictError('Document was modified concurrently');
      }
      tx.update(ref, {
        ...patch,
        version: currentVersion + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const updated = await ref.get();
    return hydrateTenantDoc<T>(updated.id, validOrgId, updated.data()!);
  }

  async delete(orgId: string, id: string): Promise<void> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validId = parse(docIdSchema, id);
    const ref = this.col(validOrgId).doc(validId);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new NotFoundError(`${this.collectionName} record not found`);
      tx.delete(ref);
    });
  }
}
