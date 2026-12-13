import type { Query } from 'firebase-admin/firestore';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ConflictError, NotFoundError, ValidationError } from '../common/errors.js';
import { parse } from '../common/validate.js';
import type {
  CustomerFilterQuery,
  CustomerRepository,
  EmailRepository,
  InteractionRepository,
  InvoiceFilterQuery,
  InvoiceRepository,
  LeadFilterQuery,
  LeadRepository,
  MeetingFilterQuery,
  MeetingRepository,
  NotificationRepository,
  PaymentRepository,
  TaskFilterQuery,
  TaskRepository,
} from '../repositories/crm.repositories.js';
import {
  createCustomerSchema,
  createEmailSchema,
  createInteractionSchema,
  createInvoiceSchema,
  createLeadSchema,
  createMeetingSchema,
  createNotificationSchema,
  createPaymentSchema,
  createTaskSchema,
  docIdSchema,
  orgIdSchema,
  updateCustomerSchema,
  updateEmailSchema,
  updateInvoiceSchema,
  updateLeadSchema,
  updateMeetingSchema,
  updateTaskSchema,
  type CreateCustomerInput,
  type CreateEmailInput,
  type CreateInteractionInput,
  type CreateInvoiceInput,
  type CreateLeadInput,
  type CreateMeetingInput,
  type CreateNotificationInput,
  type CreatePaymentInput,
  type CreateTaskInput,
  type CustomerDoc,
  type EmailDoc,
  type InteractionDoc,
  type InvoiceDoc,
  type LeadDoc,
  type MeetingDoc,
  type NotificationDoc,
  type PaginatedResult,
  type PaginationQuery,
  type PaymentDoc,
  type TaskDoc,
  type UpdateCustomerInput,
  type UpdateEmailInput,
  type UpdateInvoiceInput,
  type UpdateLeadInput,
  type UpdateMeetingInput,
  type UpdateTaskInput,
} from '../schemas/index.js';
import { FirestoreOrgCollection, hydrateTenantDoc, paginateQuery } from './firestore.base.js';

export class FirestoreCustomerRepository
  extends FirestoreOrgCollection<CustomerDoc, CreateCustomerInput, UpdateCustomerInput>
  implements CustomerRepository
{
  constructor(db: Firestore) {
    super(db, 'customers', createCustomerSchema, updateCustomerSchema);
  }

  async findByEmail(orgId: string, email: string): Promise<CustomerDoc | null> {
    const validOrgId = parse(orgIdSchema, orgId);
    const snap = await this.col(validOrgId).where('email', '==', email.trim().toLowerCase()).limit(1).get();
    return snap.empty ? null : hydrateTenantDoc<CustomerDoc>(snap.docs[0].id, validOrgId, snap.docs[0].data());
  }

  override async create(orgId: string, actorUid: string, rawInput: CreateCustomerInput): Promise<CustomerDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(createCustomerSchema, rawInput);
    const ref = this.col(validOrgId).doc();
    const now = FieldValue.serverTimestamp();

    await this.db.runTransaction(async (tx) => {
      const existing = await tx.get(this.col(validOrgId).where('email', '==', input.email).limit(1));
      if (!existing.empty) {
        throw new ConflictError('A customer with this email already exists in the organization');
      }
      tx.set(ref, {
        ...input,
        lifetimeValue: 0,
        orgId: validOrgId,
        createdBy: actorUid,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
    });

    const snap = await ref.get();
    return hydrateTenantDoc<CustomerDoc>(ref.id, validOrgId, snap.data()!);
  }

  async listFiltered(orgId: string, query?: CustomerFilterQuery): Promise<PaginatedResult<CustomerDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.col(validOrgId);
    let q: Query = colRef;
    if (query?.status) {
      q = q.where('status', '==', query.status);
    }
    q = q.orderBy('createdAt', 'desc');
    const page = await paginateQuery<CustomerDoc>(q, colRef, validOrgId, query);
    if (query?.search) {
      const term = query.search.trim().toLowerCase();
      page.items = page.items.filter(
        (c) =>
          c.name.toLowerCase().includes(term) ||
          c.email.toLowerCase().includes(term) ||
          (c.company ?? '').toLowerCase().includes(term),
      );
    }
    return page;
  }
}

export class FirestoreLeadRepository
  extends FirestoreOrgCollection<LeadDoc, CreateLeadInput, UpdateLeadInput>
  implements LeadRepository
{
  constructor(db: Firestore) {
    super(db, 'leads', createLeadSchema, updateLeadSchema);
  }

  override async create(orgId: string, actorUid: string, rawInput: CreateLeadInput): Promise<LeadDoc> {
    return super.create(orgId, actorUid, rawInput, { convertedCustomerId: null });
  }

  async listFiltered(orgId: string, query?: LeadFilterQuery): Promise<PaginatedResult<LeadDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.col(validOrgId);
    let q: Query = colRef;
    if (query?.status) q = q.where('status', '==', query.status);
    if (query?.priority) q = q.where('priority', '==', query.priority);
    if (query?.assignedUid) q = q.where('assignedUid', '==', query.assignedUid);
    q = q.orderBy('createdAt', 'desc');
    return paginateQuery<LeadDoc>(q, colRef, validOrgId, query);
  }

  async convertToCustomer(
    orgId: string,
    leadId: string,
    actorUid: string,
  ): Promise<{ lead: LeadDoc; customer: CustomerDoc }> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validLeadId = parse(docIdSchema, leadId);
    const leadRef = this.col(validOrgId).doc(validLeadId);
    const customersCol = this.db.collection('organizations').doc(validOrgId).collection('customers');
    const customerRef = customersCol.doc();

    await this.db.runTransaction(async (tx) => {
      const leadSnap = await tx.get(leadRef);
      if (!leadSnap.exists) throw new NotFoundError('Lead not found');
      const leadData = leadSnap.data()!;
      if (leadData.convertedCustomerId) {
        throw new ConflictError('Lead has already been converted');
      }

      const existingCust = await tx.get(customersCol.where('email', '==', leadData.email).limit(1));
      if (!existingCust.empty) {
        throw new ConflictError('A customer with this lead email already exists');
      }

      const now = FieldValue.serverTimestamp();
      tx.set(customerRef, {
        name: leadData.name,
        email: leadData.email,
        phone: leadData.phone ?? null,
        company: leadData.company ?? null,
        status: 'active',
        notes: leadData.notes ?? null,
        tags: [],
        lastInteractionAt: null,
        lifetimeValue: 0,
        orgId: validOrgId,
        createdBy: actorUid,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });

      tx.update(leadRef, {
        status: 'won',
        convertedCustomerId: customerRef.id,
        version: (typeof leadData.version === 'number' ? leadData.version : 1) + 1,
        updatedAt: now,
      });
    });

    const [leadSnap, custSnap] = await Promise.all([leadRef.get(), customerRef.get()]);
    return {
      lead: hydrateTenantDoc<LeadDoc>(leadSnap.id, validOrgId, leadSnap.data()!),
      customer: hydrateTenantDoc<CustomerDoc>(custSnap.id, validOrgId, custSnap.data()!),
    };
  }
}

export class FirestoreInteractionRepository implements InteractionRepository {
  constructor(private readonly db: Firestore) {}

  private col(orgId: string) {
    return this.db.collection('organizations').doc(parse(orgIdSchema, orgId)).collection('interactions');
  }

  async create(orgId: string, actorUid: string, rawInput: CreateInteractionInput): Promise<InteractionDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(createInteractionSchema, rawInput);
    const ref = this.col(validOrgId).doc();
    const now = FieldValue.serverTimestamp();
    const occurredAt = input.occurredAt ?? new Date().toISOString();

    await ref.set({
      ...input,
      occurredAt,
      orgId: validOrgId,
      createdBy: actorUid,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    const snap = await ref.get();
    return hydrateTenantDoc<InteractionDoc>(ref.id, validOrgId, snap.data()!);
  }

  async listByCustomer(
    orgId: string,
    customerId: string,
    query?: PaginationQuery,
  ): Promise<PaginatedResult<InteractionDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validCustomerId = parse(docIdSchema, customerId);
    const colRef = this.col(validOrgId);
    return paginateQuery<InteractionDoc>(
      colRef.where('customerId', '==', validCustomerId).orderBy('occurredAt', 'desc'),
      colRef,
      validOrgId,
      query,
    );
  }

  async listByTarget(
    orgId: string,
    filter: { customerId?: string; leadId?: string },
    query?: PaginationQuery,
  ): Promise<PaginatedResult<InteractionDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.col(validOrgId);
    let q: Query = colRef;
    if (filter.customerId) {
      q = q.where('customerId', '==', parse(docIdSchema, filter.customerId));
    } else if (filter.leadId) {
      q = q.where('leadId', '==', parse(docIdSchema, filter.leadId));
    }
    return paginateQuery<InteractionDoc>(q.orderBy('occurredAt', 'desc'), colRef, validOrgId, query);
  }
}

export class FirestoreEmailRepository
  extends FirestoreOrgCollection<EmailDoc, CreateEmailInput, UpdateEmailInput>
  implements EmailRepository
{
  constructor(db: Firestore) {
    super(db, 'emails', createEmailSchema, updateEmailSchema);
  }

  override async create(orgId: string, actorUid: string, rawInput: CreateEmailInput): Promise<EmailDoc> {
    return super.create(orgId, actorUid, rawInput, { sentAt: null });
  }
}

function computeInvoiceTotals(
  lineItems: { quantity: number; unitPrice: number }[],
  taxRatePercent: number,
  discountAmount: number,
) {
  const subtotal = Math.round(lineItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 100) / 100;
  const taxableBase = Math.max(0, subtotal - discountAmount);
  const taxAmount = Math.round(taxableBase * (taxRatePercent / 100) * 100) / 100;
  const totalAmount = Math.round((taxableBase + taxAmount) * 100) / 100;
  return { subtotal, taxAmount, totalAmount };
}

export class FirestoreInvoiceRepository
  extends FirestoreOrgCollection<InvoiceDoc, CreateInvoiceInput, UpdateInvoiceInput>
  implements InvoiceRepository
{
  constructor(db: Firestore) {
    super(db, 'invoices', createInvoiceSchema, updateInvoiceSchema);
  }

  override async create(orgId: string, actorUid: string, rawInput: CreateInvoiceInput): Promise<InvoiceDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(createInvoiceSchema, rawInput);
    const invoiceNumber = input.invoiceNumber ?? `INV-${Date.now()}`;
    const { subtotal, taxAmount, totalAmount } = computeInvoiceTotals(
      input.lineItems,
      input.taxRatePercent,
      input.discountAmount,
    );

    const ref = this.col(validOrgId).doc();
    const now = FieldValue.serverTimestamp();

    await this.db.runTransaction(async (tx) => {
      const dup = await tx.get(this.col(validOrgId).where('invoiceNumber', '==', invoiceNumber).limit(1));
      if (!dup.empty) {
        throw new ConflictError(`Invoice number ${invoiceNumber} already exists`);
      }
      tx.set(ref, {
        customerId: input.customerId,
        invoiceNumber,
        lineItems: input.lineItems,
        subtotal,
        taxRatePercent: input.taxRatePercent,
        taxAmount,
        discountAmount: input.discountAmount,
        totalAmount,
        amountPaid: 0,
        currency: input.currency,
        status: 'draft',
        dueDate: input.dueDate,
        paidAt: null,
        pdfStoragePath: null,
        notes: input.notes ?? null,
        orgId: validOrgId,
        createdBy: actorUid,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
    });

    const snap = await ref.get();
    return hydrateTenantDoc<InvoiceDoc>(ref.id, validOrgId, snap.data()!);
  }

  async recordPayment(
    orgId: string,
    actorUid: string,
    rawInput: CreatePaymentInput,
  ): Promise<{ invoice: InvoiceDoc; payment: PaymentDoc }> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(createPaymentSchema, rawInput);
    const invRef = this.col(validOrgId).doc(input.invoiceId);
    const payRef = this.db.collection('organizations').doc(validOrgId).collection('payments').doc();
    const paidAt = input.paidAt ?? new Date().toISOString();

    await this.db.runTransaction(async (tx) => {
      const invSnap = await tx.get(invRef);
      if (!invSnap.exists) throw new NotFoundError('Invoice not found');
      const inv = invSnap.data()!;
      if (inv.status === 'cancelled') throw new ConflictError('Cannot pay a cancelled invoice');
      if (inv.status === 'paid') throw new ConflictError('Invoice is already paid');

      const remaining = Math.round((inv.totalAmount - (inv.amountPaid ?? 0)) * 100) / 100;
      if (input.amount > remaining) {
        throw new ValidationError(`Payment amount exceeds remaining balance (${remaining})`);
      }

      if (input.reference) {
        const payCol = this.db.collection('organizations').doc(validOrgId).collection('payments');
        const dupRef = await tx.get(
          payCol.where('invoiceId', '==', input.invoiceId).where('reference', '==', input.reference).limit(1),
        );
        if (!dupRef.empty) {
          throw new ConflictError('Duplicate payment reference for this invoice');
        }
      }

      const nextPaid = Math.round(((inv.amountPaid ?? 0) + input.amount) * 100) / 100;
      const fullyPaid = nextPaid >= inv.totalAmount;
      const now = FieldValue.serverTimestamp();

      tx.set(payRef, {
        ...input,
        customerId: inv.customerId,
        paidAt,
        orgId: validOrgId,
        createdBy: actorUid,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });

      tx.update(invRef, {
        amountPaid: nextPaid,
        status: fullyPaid ? 'paid' : inv.status,
        paidAt: fullyPaid ? paidAt : null,
        version: (typeof inv.version === 'number' ? inv.version : 1) + 1,
        updatedAt: now,
      });
    });

    const [invSnap, paySnap] = await Promise.all([invRef.get(), payRef.get()]);
    return {
      invoice: hydrateTenantDoc<InvoiceDoc>(invSnap.id, validOrgId, invSnap.data()!),
      payment: hydrateTenantDoc<PaymentDoc>(paySnap.id, validOrgId, paySnap.data()!),
    };
  }

  async listFiltered(orgId: string, query?: InvoiceFilterQuery): Promise<PaginatedResult<InvoiceDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.col(validOrgId);
    let q: Query = colRef;
    if (query?.status) q = q.where('status', '==', query.status);
    if (query?.customerId) q = q.where('customerId', '==', parse(docIdSchema, query.customerId));
    return paginateQuery<InvoiceDoc>(q.orderBy('createdAt', 'desc'), colRef, validOrgId, query);
  }

  async recalculateAndUpdate(
    orgId: string,
    id: string,
    rawPatch: UpdateInvoiceInput,
    expectedVersion?: number,
  ): Promise<InvoiceDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validId = parse(docIdSchema, id);
    const patch = parse(updateInvoiceSchema, rawPatch);
    const ref = this.col(validOrgId).doc(validId);

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new NotFoundError('Invoice not found');
      const cur = snap.data()!;
      const curVer = typeof cur.version === 'number' ? cur.version : 1;
      if (expectedVersion !== undefined && curVer !== expectedVersion) {
        throw new ConflictError('Document was modified concurrently');
      }
      if (cur.status === 'paid' || cur.status === 'cancelled') {
        throw new ConflictError(`Cannot modify a ${cur.status} invoice`);
      }

      const lineItems = patch.lineItems ?? cur.lineItems;
      const taxRatePercent = patch.taxRatePercent ?? cur.taxRatePercent;
      const discountAmount = patch.discountAmount ?? cur.discountAmount;
      const totals = computeInvoiceTotals(lineItems, taxRatePercent, discountAmount);

      tx.update(ref, {
        ...patch,
        ...totals,
        version: curVer + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const updated = await ref.get();
    return hydrateTenantDoc<InvoiceDoc>(updated.id, validOrgId, updated.data()!);
  }

  async cancel(orgId: string, id: string): Promise<InvoiceDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validId = parse(docIdSchema, id);
    const ref = this.col(validOrgId).doc(validId);

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new NotFoundError('Invoice not found');
      const cur = snap.data()!;
      if (cur.status === 'paid') throw new ConflictError('Cannot cancel a paid invoice');
      if (cur.status === 'cancelled') throw new ConflictError('Invoice is already cancelled');
      tx.update(ref, {
        status: 'cancelled',
        version: (typeof cur.version === 'number' ? cur.version : 1) + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const updated = await ref.get();
    return hydrateTenantDoc<InvoiceDoc>(updated.id, validOrgId, updated.data()!);
  }

  async listOverdue(orgId: string, query?: PaginationQuery): Promise<PaginatedResult<InvoiceDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.col(validOrgId);
    return paginateQuery<InvoiceDoc>(
      colRef.where('status', '==', 'overdue').orderBy('dueDate', 'asc'),
      colRef,
      validOrgId,
      query,
    );
  }
}

export class FirestorePaymentRepository implements PaymentRepository {
  constructor(private readonly db: Firestore) {}

  async listByInvoice(
    orgId: string,
    invoiceId: string,
    query?: PaginationQuery,
  ): Promise<PaginatedResult<PaymentDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validInvoiceId = parse(docIdSchema, invoiceId);
    const colRef = this.db.collection('organizations').doc(validOrgId).collection('payments');
    return paginateQuery<PaymentDoc>(
      colRef.where('invoiceId', '==', validInvoiceId).orderBy('paidAt', 'desc'),
      colRef,
      validOrgId,
      query,
    );
  }

  async list(
    orgId: string,
    filter?: { invoiceId?: string },
    query?: PaginationQuery,
  ): Promise<PaginatedResult<PaymentDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.db.collection('organizations').doc(validOrgId).collection('payments');
    let q: Query = colRef;
    if (filter?.invoiceId) {
      q = q.where('invoiceId', '==', parse(docIdSchema, filter.invoiceId));
    }
    return paginateQuery<PaymentDoc>(q.orderBy('paidAt', 'desc'), colRef, validOrgId, query);
  }
}

export class FirestoreMeetingRepository
  extends FirestoreOrgCollection<MeetingDoc, CreateMeetingInput, UpdateMeetingInput>
  implements MeetingRepository
{
  constructor(db: Firestore) {
    super(db, 'meetings', createMeetingSchema, updateMeetingSchema);
  }

  async listFiltered(orgId: string, query?: MeetingFilterQuery): Promise<PaginatedResult<MeetingDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.col(validOrgId);
    let q: Query = colRef;
    if (query?.status) q = q.where('status', '==', query.status);
    if (query?.customerId) q = q.where('customerId', '==', parse(docIdSchema, query.customerId));
    return paginateQuery<MeetingDoc>(q.orderBy('startTime', 'asc'), colRef, validOrgId, query);
  }

  async findConflict(
    orgId: string,
    startTime: string,
    endTime: string,
    excludeMeetingId?: string,
  ): Promise<MeetingDoc | null> {
    const validOrgId = parse(orgIdSchema, orgId);
    const startMs = new Date(startTime).getTime();
    const endMs = new Date(endTime).getTime();
    const snap = await this.col(validOrgId)
      .where('status', 'in', ['scheduled', 'rescheduled'])
      .limit(100)
      .get();

    for (const docSnap of snap.docs) {
      if (excludeMeetingId && docSnap.id === excludeMeetingId) continue;
      const data = docSnap.data();
      const s = new Date(data.startTime).getTime();
      const e = new Date(data.endTime).getTime();
      if (s < endMs && e > startMs) {
        return hydrateTenantDoc<MeetingDoc>(docSnap.id, validOrgId, data);
      }
    }
    return null;
  }
}

export class FirestoreTaskRepository
  extends FirestoreOrgCollection<TaskDoc, CreateTaskInput, UpdateTaskInput>
  implements TaskRepository
{
  constructor(db: Firestore) {
    super(db, 'tasks', createTaskSchema, updateTaskSchema);
  }

  async listFiltered(orgId: string, query?: TaskFilterQuery): Promise<PaginatedResult<TaskDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const colRef = this.col(validOrgId);
    let q: Query = colRef;
    if (query?.status) q = q.where('status', '==', query.status);
    if (query?.priority) q = q.where('priority', '==', query.priority);
    if (query?.assigneeUid) q = q.where('assigneeUid', '==', parse(docIdSchema, query.assigneeUid));
    return paginateQuery<TaskDoc>(q.orderBy('createdAt', 'desc'), colRef, validOrgId, query);
  }
}

export class FirestoreNotificationRepository implements NotificationRepository {
  constructor(private readonly db: Firestore) {}

  private col(orgId: string) {
    return this.db.collection('organizations').doc(parse(orgIdSchema, orgId)).collection('notifications');
  }

  async create(orgId: string, actorUid: string, rawInput: CreateNotificationInput): Promise<NotificationDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const input = parse(createNotificationSchema, rawInput);
    const col = this.col(validOrgId);
    const ref = input.dedupeKey ? col.doc(`${input.userId}_${input.dedupeKey}`) : col.doc();
    const now = FieldValue.serverTimestamp();

    if (input.dedupeKey) {
      await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          tx.set(ref, {
            ...input,
            read: false,
            readAt: null,
            orgId: validOrgId,
            createdBy: actorUid,
            version: 1,
            createdAt: now,
            updatedAt: now,
          });
        }
      });
    } else {
      await ref.set({
        ...input,
        read: false,
        readAt: null,
        orgId: validOrgId,
        createdBy: actorUid,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
    }
    const snap = await ref.get();
    return hydrateTenantDoc<NotificationDoc>(ref.id, validOrgId, snap.data()!);
  }

  async listForUser(
    orgId: string,
    userId: string,
    query?: PaginationQuery & { unreadOnly?: boolean },
  ): Promise<PaginatedResult<NotificationDoc>> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validUserId = parse(docIdSchema, userId);
    const colRef = this.col(validOrgId);
    let q = colRef.where('userId', '==', validUserId);
    if (query?.unreadOnly) {
      q = q.where('read', '==', false);
    }
    return paginateQuery<NotificationDoc>(
      q.orderBy('createdAt', 'desc'),
      colRef,
      validOrgId,
      query,
    );
  }

  async markRead(orgId: string, userId: string, notificationId: string): Promise<NotificationDoc> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validId = parse(docIdSchema, notificationId);
    const ref = this.col(validOrgId).doc(validId);

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data()!.userId !== userId) {
        throw new NotFoundError('Notification not found');
      }
      tx.update(ref, {
        read: true,
        readAt: new Date().toISOString(),
        version: (typeof snap.data()!.version === 'number' ? snap.data()!.version : 1) + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const snap = await ref.get();
    return hydrateTenantDoc<NotificationDoc>(snap.id, validOrgId, snap.data()!);
  }

  async markAllRead(orgId: string, userId: string): Promise<{ updatedCount: number }> {
    const validOrgId = parse(orgIdSchema, orgId);
    const validUserId = parse(docIdSchema, userId);
    const snap = await this.col(validOrgId)
      .where('userId', '==', validUserId)
      .where('read', '==', false)
      .limit(100)
      .get();

    if (snap.empty) return { updatedCount: 0 };
    const batch = this.db.batch();
    const readAt = new Date().toISOString();
    for (const d of snap.docs) {
      batch.update(d.ref, {
        read: true,
        readAt,
        version: (typeof d.data().version === 'number' ? d.data().version : 1) + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    return { updatedCount: snap.size };
  }
}
