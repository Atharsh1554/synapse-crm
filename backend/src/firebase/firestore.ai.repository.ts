import type { Query } from 'firebase-admin/firestore';
import { createHash, randomUUID } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ConflictError, NotFoundError } from '../common/errors.js';
import { parse } from '../common/validate.js';
import type {
  AgentLogRepository,
  AiConversationRepository,
  ApprovalRepository,
  AuditLogRepository,
  AutomationRuleRepository,
  IntegrationRepository,
} from '../repositories/crm.repositories.js';
import {
  createAgentActionSchema,
  createAgentRunSchema,
  createAiConversationSchema,
  createAiMessageSchema,
  createApprovalSchema,
  createAutomationRuleSchema,
  docIdSchema,
  orgIdSchema,
  paginationQuerySchema,
  updateAutomationRuleSchema,
  upsertIntegrationSchema,
  type AgentActionDoc,
  type AgentRunDoc,
  type AiConversationDoc,
  type AiMessageDoc,
  type ApprovalDoc,
  type ApprovalStatus,
  type AuditLogDoc,
  type AutomationRuleDoc,
  type CreateAgentActionInput,
  type CreateAgentRunInput,
  type CreateAiConversationInput,
  type CreateAiMessageInput,
  type CreateApprovalInput,
  type CreateAutomationRuleInput,
  type IntegrationDoc,
  type IntegrationPublicView,
  type PaginatedResult,
  type PaginationQuery,
  type UpdateAutomationRuleInput,
  type UpsertIntegrationInput,
} from '../schemas/index.js';
import { FirestoreOrgCollection, hydrateTenantDoc, paginateQuery, tsToIso } from './firestore.base.js';

const VALID_APPROVAL_TRANSITIONS: Record<ApprovalStatus, ApprovalStatus[]> = {
  PENDING: ['APPROVED', 'REJECTED', 'EXPIRED'],
  APPROVED: ['EXECUTING', 'EXPIRED', 'FAILED'],
  EXECUTING: ['COMPLETED', 'FAILED'],
  COMPLETED: [],
  REJECTED: [],
  EXPIRED: [],
  FAILED: ['EXECUTING'],
};

export function computeApprovalPayloadHash(
  orgId: string,
  actionType: string,
  payload: Record<string, unknown>,
): string {
  const sortedKeys = Object.keys(payload).sort();
  const canonical: Record<string, unknown> = {};
  for (const k of sortedKeys) canonical[k] = payload[k];
  return createHash('sha256')
    .update(JSON.stringify({ orgId, actionType, payload: canonical }))
    .digest('hex');
}

export class FirestoreIntegrationRepository implements IntegrationRepository {
  constructor(private readonly db: Firestore) {}

  private col(orgId: string) {
    return this.db.collection('organizations').doc(parse(orgIdSchema, orgId)).collection('integrations');
  }

  private stripSecrets(doc: IntegrationDoc): IntegrationPublicView {
    const { encryptedRefreshToken: _secret, ...publicView } = doc;
    return publicView;
  }

  async upsert(orgId: string, actorUid: string, rawInput: UpsertIntegrationInput): Promise<IntegrationPublicView> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(upsertIntegrationSchema, rawInput);
    const ref = this.col(validOrgId).doc(input.provider);

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = FieldValue.serverTimestamp();
      if (!snap.exists) {
        tx.set(ref, {
          ...input,
          tokenExpiresAt: input.tokenExpiresAt ?? null,
          orgId: validOrgId,
          createdBy: actorUid,
          version: 1,
          createdAt: now,
          updatedAt: now,
        });
      } else {
        const prev = snap.data()!;
        tx.update(ref, {
          ...input,
          version: (typeof prev.version === 'number' ? prev.version : 1) + 1,
          updatedAt: now,
        });
      }
    });

    const saved = await ref.get();
    return this.stripSecrets(hydrateTenantDoc<IntegrationDoc>(saved.id, validOrgId, saved.data()!));
  }

  async listPublic(orgId: string): Promise<IntegrationPublicView[]> {
    const validOrgId = parse(orgIdSchema, orgId);
    const snap = await this.col(validOrgId).limit(20).get();
    return snap.docs.map((d) => this.stripSecrets(hydrateTenantDoc<IntegrationDoc>(d.id, validOrgId, d.data())));
  }

  async getWithSecretsServerOnly(
    orgId: string,
    provider: IntegrationDoc['provider'],
  ): Promise<IntegrationDoc | null> {
    const validOrgId = parse(orgIdSchema, orgId);
    const snap = await this.col(validOrgId).doc(provider).get();
    return snap.exists ? hydrateTenantDoc<IntegrationDoc>(snap.id, validOrgId, snap.data()!) : null;
  }

  async updateSyncState(
    orgId: string,
    provider: IntegrationDoc['provider'],
    patch: { status?: IntegrationDoc['status']; syncCursor?: string | null; lastSyncedAt?: string | null; lastError?: string | null },
  ): Promise<void> {
    const validOrgId = parse(orgIdSchema, orgId);
    const ref = this.col(validOrgId).doc(provider);
    await ref.set(
      {
        ...patch,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  async disconnect(orgId: string, provider: IntegrationDoc['provider']): Promise<void> {
    const validOrgId = parse(orgIdSchema, orgId);
    const ref = this.col(validOrgId).doc(provider);
    const snap = await ref.get();
    if (!snap.exists) return;
    await ref.update({
      status: 'disconnected',
      encryptedRefreshToken: FieldValue.delete(),
      tokenExpiresAt: null,
      lastError: null,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
}

export class FirestoreAiConversationRepository implements AiConversationRepository {
  constructor(private readonly db: Firestore) {}

  private col(orgId: string) {
    return this.db.collection('organizations').doc(parse(orgIdSchema, orgId)).collection('ai_conversations');
  }

  async createConversation(
    orgId: string,
    actorUid: string,
    rawInput: CreateAiConversationInput,
  ): Promise<AiConversationDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(createAiConversationSchema, rawInput);
    const ref = this.col(validOrgId).doc();
    const now = FieldValue.serverTimestamp();
    await ref.set({
      ...input,
      messageCount: 0,
      lastMessageAt: null,
      orgId: validOrgId,
      createdBy: actorUid,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    const snap = await ref.get();
    return hydrateTenantDoc<AiConversationDoc>(ref.id, validOrgId, snap.data()!);
  }

  async getConversation(orgId: string, conversationId: string): Promise<AiConversationDoc | null> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validConvId = parse(docIdSchema, conversationId);
    const snap = await this.col(validOrgId).doc(validConvId).get();
    return snap.exists ? hydrateTenantDoc<AiConversationDoc>(snap.id, validOrgId, snap.data()!) : null;
  }

  async listConversations(
    orgId: string,
    userId: string,
    query?: PaginationQuery,
  ): Promise<PaginatedResult<AiConversationDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validUserId = parse(docIdSchema, userId);
    const colRef = this.col(validOrgId);
    return paginateQuery<AiConversationDoc>(
      colRef.where('userId', '==', validUserId).orderBy('createdAt', 'desc'),
      colRef,
      validOrgId,
      query,
    );
  }

  async addMessage(
    orgId: string,
    conversationId: string,
    actorUid: string,
    rawInput: CreateAiMessageInput,
  ): Promise<AiMessageDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validConvId = parse(docIdSchema, conversationId);
    const input = parse(createAiMessageSchema, rawInput);
    const convRef = this.col(validOrgId).doc(validConvId);
    const msgRef = convRef.collection('messages').doc();

    await this.db.runTransaction(async (tx) => {
      const convSnap = await tx.get(convRef);
      if (!convSnap.exists) throw new NotFoundError('AI conversation not found');
      const now = FieldValue.serverTimestamp();
      const prev = convSnap.data()!;

      tx.set(msgRef, {
        ...input,
        conversationId: validConvId,
        orgId: validOrgId,
        createdBy: actorUid,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });

      tx.update(convRef, {
        messageCount: (typeof prev.messageCount === 'number' ? prev.messageCount : 0) + 1,
        lastMessageAt: new Date().toISOString(),
        version: (typeof prev.version === 'number' ? prev.version : 1) + 1,
        updatedAt: now,
      });
    });

    const msgSnap = await msgRef.get();
    return hydrateTenantDoc<AiMessageDoc>(msgSnap.id, validOrgId, msgSnap.data()!);
  }

  async listMessages(
    orgId: string,
    conversationId: string,
    query?: PaginationQuery,
  ): Promise<PaginatedResult<AiMessageDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validConvId = parse(docIdSchema, conversationId);
    const msgCol = this.col(validOrgId).doc(validConvId).collection('messages');
    return paginateQuery<AiMessageDoc>(msgCol.orderBy('createdAt', 'asc'), msgCol, validOrgId, query);
  }
}

export class FirestoreAgentLogRepository implements AgentLogRepository {
  constructor(private readonly db: Firestore) {}

  private orgRef(orgId: string) {
    return this.db.collection('organizations').doc(parse(orgIdSchema, orgId));
  }

  async createRun(orgId: string, actorUid: string, rawInput: CreateAgentRunInput): Promise<AgentRunDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(createAgentRunSchema, rawInput);
    const ref = this.orgRef(validOrgId).collection('agent_runs').doc();
    const now = FieldValue.serverTimestamp();
    await ref.set({
      ...input,
      orgId: validOrgId,
      createdBy: actorUid,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    const snap = await ref.get();
    return hydrateTenantDoc<AgentRunDoc>(ref.id, validOrgId, snap.data()!);
  }

  async updateRunStatus(
    orgId: string,
    runId: string,
    status: AgentRunDoc['status'],
    errorMessage?: string | null,
  ): Promise<AgentRunDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validRunId = parse(docIdSchema, runId);
    const ref = this.orgRef(validOrgId).collection('agent_runs').doc(validRunId);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new NotFoundError('Agent run not found');
      tx.update(ref, {
        status,
        errorMessage: errorMessage ?? null,
        version: (typeof snap.data()!.version === 'number' ? snap.data()!.version : 1) + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    const snap = await ref.get();
    return hydrateTenantDoc<AgentRunDoc>(snap.id, validOrgId, snap.data()!);
  }

  async createAction(orgId: string, actorUid: string, rawInput: CreateAgentActionInput): Promise<AgentActionDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(createAgentActionSchema, rawInput);
    const ref = this.orgRef(validOrgId).collection('agent_actions').doc();
    const now = FieldValue.serverTimestamp();
    await ref.set({
      ...input,
      orgId: validOrgId,
      createdBy: actorUid,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    const snap = await ref.get();
    return hydrateTenantDoc<AgentActionDoc>(ref.id, validOrgId, snap.data()!);
  }

  async listRuns(
    orgId: string,
    query?: PaginationQuery & { status?: AgentRunDoc['status'] },
  ): Promise<PaginatedResult<AgentRunDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.orgRef(validOrgId).collection('agent_runs');
    let q: Query = colRef;
    if (query?.status) {
      q = q.where('status', '==', query.status);
    }
    return paginateQuery<AgentRunDoc>(q.orderBy('createdAt', 'desc'), colRef, validOrgId, query);
  }

  async getRunById(orgId: string, runId: string): Promise<AgentRunDoc | null> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validRunId = parse(docIdSchema, runId);
    const snap = await this.orgRef(validOrgId).collection('agent_runs').doc(validRunId).get();
    return snap.exists ? hydrateTenantDoc<AgentRunDoc>(snap.id, validOrgId, snap.data()!) : null;
  }

  async listActionsForRun(
    orgId: string,
    runId: string,
    query?: PaginationQuery,
  ): Promise<PaginatedResult<AgentActionDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validRunId = parse(docIdSchema, runId);
    const colRef = this.orgRef(validOrgId).collection('agent_actions');
    return paginateQuery<AgentActionDoc>(
      colRef.where('runId', '==', validRunId).orderBy('createdAt', 'asc'),
      colRef,
      validOrgId,
      query,
    );
  }

  async getRunWithActions(
    orgId: string,
    runId: string,
  ): Promise<{ run: AgentRunDoc; actions: AgentActionDoc[] } | null> {
    const run = await this.getRunById(orgId, runId);
    if (!run) return null;
    const actionsPage = await this.listActionsForRun(orgId, runId, { limit: 100 });
    return { run, actions: actionsPage.items };
  }
}

export class FirestoreAutomationRuleRepository
  extends FirestoreOrgCollection<AutomationRuleDoc, CreateAutomationRuleInput, UpdateAutomationRuleInput>
  implements AutomationRuleRepository
{
  constructor(db: Firestore) {
    super(db, 'automation_rules', createAutomationRuleSchema, updateAutomationRuleSchema);
  }
}

export class FirestoreApprovalRepository implements ApprovalRepository {
  constructor(private readonly db: Firestore) {}

  private col(orgId: string) {
    return this.db.collection('organizations').doc(parse(orgIdSchema, orgId)).collection('approvals');
  }

  async create(orgId: string, actorUid: string, rawInput: CreateApprovalInput): Promise<ApprovalDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(createApprovalSchema, rawInput);
    const ref = this.col(validOrgId).doc();
    const now = FieldValue.serverTimestamp();

    await this.db.runTransaction(async (tx) => {
      const dup = await tx.get(this.col(validOrgId).where('idempotencyKey', '==', input.idempotencyKey).limit(1));
      if (!dup.empty) {
        throw new ConflictError('Duplicate approval request (idempotencyKey already exists)');
      }
      const payloadHash = computeApprovalPayloadHash(validOrgId, input.actionType, input.payload);
      tx.set(ref, {
        ...input,
        payloadHash,
        status: 'PENDING',
        reviewedBy: null,
        reviewedAt: null,
        executionStartedAtMs: null,
        executionLeaseId: null,
        executedAt: null,
        executionError: null,
        orgId: validOrgId,
        createdBy: actorUid,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
    });

    const snap = await ref.get();
    return hydrateTenantDoc<ApprovalDoc>(ref.id, validOrgId, snap.data()!);
  }

  async getById(orgId: string, id: string): Promise<ApprovalDoc | null> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validId = parse(docIdSchema, id);
    const snap = await this.col(validOrgId).doc(validId).get();
    return snap.exists ? hydrateTenantDoc<ApprovalDoc>(snap.id, validOrgId, snap.data()!) : null;
  }

  async listByStatus(
    orgId: string,
    status?: ApprovalStatus,
    query?: PaginationQuery,
  ): Promise<PaginatedResult<ApprovalDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.col(validOrgId);
    const base = status
      ? colRef.where('status', '==', status).orderBy('createdAt', 'desc')
      : colRef.orderBy('createdAt', 'desc');
    return paginateQuery<ApprovalDoc>(base, colRef, validOrgId, query);
  }

  async transition(
    orgId: string,
    id: string,
    expectedStatus: ApprovalStatus,
    nextStatus: ApprovalStatus,
    actorUid: string,
    error?: string | null,
    options?: { executionLeaseId?: string | null; expectedLeaseId?: string | null },
  ): Promise<ApprovalDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validId = parse(docIdSchema, id);
    const ref = this.col(validOrgId).doc(validId);

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new NotFoundError('Approval not found');
      const data = snap.data()!;
      const current = data.status as ApprovalStatus;
      const isStaleExecuting =
        current === 'EXECUTING' &&
        nextStatus === 'EXECUTING' &&
        typeof data.executionStartedAtMs === 'number' &&
        Date.now() - data.executionStartedAtMs > 60_000;

      if (current !== expectedStatus && !isStaleExecuting) {
        throw new ConflictError(`Approval status is ${current}, expected ${expectedStatus}`);
      }
      if (!isStaleExecuting && !VALID_APPROVAL_TRANSITIONS[current].includes(nextStatus)) {
        throw new ConflictError(`Invalid approval transition from ${current} to ${nextStatus}`);
      }
      if (options?.expectedLeaseId && data.executionLeaseId !== options.expectedLeaseId) {
        throw new ConflictError('Approval execution lease mismatch (stale worker fenced)');
      }
      if ((nextStatus === 'APPROVED' || nextStatus === 'EXECUTING') && data.expiresAt && new Date(data.expiresAt).getTime() <= Date.now()) {
        throw new ConflictError('Approval request has expired');
      }

      if (typeof data.payloadHash === 'string') {
        const expectedHash = computeApprovalPayloadHash(validOrgId, String(data.actionType), (data.payload ?? {}) as Record<string, unknown>);
        if (data.payloadHash !== expectedHash) {
          throw new ConflictError('Approval payload integrity check failed');
        }
      }

      const patch: Record<string, unknown> = {
        status: nextStatus,
        version: (typeof data.version === 'number' ? data.version : 1) + 1,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (nextStatus === 'EXECUTING') {
        patch.executionStartedAtMs = Date.now();
        patch.executionLeaseId = options?.executionLeaseId ?? randomUUID();
      }
      if (nextStatus === 'APPROVED' || nextStatus === 'REJECTED') {
        patch.reviewedBy = actorUid;
        patch.reviewedAt = new Date().toISOString();
      }
      if (nextStatus === 'COMPLETED') {
        patch.executedAt = new Date().toISOString();
        patch.executionLeaseId = null;
      }
      if (nextStatus === 'FAILED') {
        patch.executionError = error ?? 'Execution failed';
        patch.executionLeaseId = null;
      }

      tx.update(ref, patch);
    });

    const updated = await ref.get();
    return hydrateTenantDoc<ApprovalDoc>(updated.id, validOrgId, updated.data()!);
  }
}

export class FirestoreAuditLogRepository implements AuditLogRepository {
  constructor(private readonly db: Firestore) {}

  async record(
    orgId: string,
    entry: {
      actorUid: string;
      action: string;
      targetType?: string;
      targetId?: string;
      details?: Record<string, unknown>;
    },
  ): Promise<void> {
    const validOrgId = parse(orgIdSchema, orgId);
    await this.db.collection('organizations').doc(validOrgId).collection('audit_logs').add({
      ...entry,
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  async list(orgId: string, query?: PaginationQuery): Promise<PaginatedResult<AuditLogDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const { limit, cursor } = parse(paginationQuerySchema, query ?? {});
    const colRef = this.db.collection('organizations').doc(validOrgId).collection('audit_logs');
    let q = colRef.orderBy('createdAt', 'desc').limit(limit + 1);
    if (cursor) {
      const cursorSnap = await colRef.doc(cursor).get();
      if (!cursorSnap.exists) throw new NotFoundError('Pagination cursor not found');
      q = q.startAfter(cursorSnap);
    }
    const snap = await q.get();
    const hasMore = snap.docs.length > limit;
    const docs = hasMore ? snap.docs.slice(0, limit) : snap.docs;
    return {
      items: docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          orgId: validOrgId,
          actorUid: String(data.actorUid ?? ''),
          action: String(data.action ?? ''),
          targetType: data.targetType,
          targetId: data.targetId,
          details: data.details,
          createdAt: tsToIso(data.createdAt),
        };
      }),
      nextCursor: hasMore ? docs[docs.length - 1].id : null,
    };
  }
}
