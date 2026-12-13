import { ConflictError, NotFoundError, ValidationError } from '../common/errors.js';
import type { TenantContext } from '../auth/tenant.guard.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import type {
  AuditLogWriter,
  CustomerFilterQuery,
  CustomerRepository,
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
import type {
  CreateCustomerInput,
  CreateInteractionInput,
  CreateInvoiceInput,
  CreateLeadInput,
  CreateMeetingInput,
  CreatePaymentInput,
  CreateTaskInput,
  PaginationQuery,
  UpdateCustomerInput,
  UpdateInvoiceInput,
  UpdateLeadInput,
  UpdateMeetingInput,
  UpdateTaskInput,
} from '../schemas/index.js';

export interface CrmRepositories {
  orgs: OrganizationRepository;
  customers: CustomerRepository;
  leads: LeadRepository;
  interactions: InteractionRepository;
  invoices: InvoiceRepository;
  payments: PaymentRepository;
  meetings: MeetingRepository;
  tasks: TaskRepository;
  notifications: NotificationRepository;
  audit: AuditLogWriter;
}

export class CrmService {
  constructor(private readonly repos: CrmRepositories) {}

  private async ensureOrgMember(orgId: string, uid: string) {
    const m = await this.repos.orgs.getMember(orgId, uid);
    if (!m) throw new ValidationError('Assigned user is not a member of this organization');
  }

  private async ensureCustomerExists(orgId: string, customerId: string) {
    const c = await this.repos.customers.getById(orgId, customerId);
    if (!c) throw new NotFoundError('Customer not found');
    return c;
  }

  // Customers
  listCustomers(ctx: TenantContext, query?: CustomerFilterQuery) {
    return this.repos.customers.listFiltered(ctx.orgId, query);
  }

  async getCustomer(ctx: TenantContext, id: string) {
    return this.ensureCustomerExists(ctx.orgId, id);
  }

  async createCustomer(ctx: TenantContext, input: CreateCustomerInput) {
    const created = await this.repos.customers.create(ctx.orgId, ctx.actorUid, input);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'customer.create',
      targetType: 'customer',
      targetId: created.id,
    });
    return created;
  }

  async updateCustomer(ctx: TenantContext, id: string, patch: UpdateCustomerInput, expectedVersion?: number) {
    const updated = await this.repos.customers.update(ctx.orgId, id, patch, expectedVersion);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'customer.update',
      targetType: 'customer',
      targetId: id,
    });
    return updated;
  }

  async archiveCustomer(ctx: TenantContext, id: string) {
    const archived = await this.repos.customers.update(ctx.orgId, id, { status: 'inactive' });
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'customer.archive',
      targetType: 'customer',
      targetId: id,
    });
    return archived;
  }

  // Leads
  listLeads(ctx: TenantContext, query?: LeadFilterQuery) {
    return this.repos.leads.listFiltered(ctx.orgId, query);
  }

  async getLead(ctx: TenantContext, id: string) {
    const lead = await this.repos.leads.getById(ctx.orgId, id);
    if (!lead) throw new NotFoundError('Lead not found');
    return lead;
  }

  async createLead(ctx: TenantContext, input: CreateLeadInput) {
    if (input.assignedUid) await this.ensureOrgMember(ctx.orgId, input.assignedUid);
    const lead = await this.repos.leads.create(ctx.orgId, ctx.actorUid, input);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'lead.create',
      targetType: 'lead',
      targetId: lead.id,
    });
    return lead;
  }

  async updateLead(ctx: TenantContext, id: string, patch: UpdateLeadInput, expectedVersion?: number) {
    if (patch.assignedUid) await this.ensureOrgMember(ctx.orgId, patch.assignedUid);
    const lead = await this.repos.leads.update(ctx.orgId, id, patch, expectedVersion);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'lead.update',
      targetType: 'lead',
      targetId: id,
    });
    return lead;
  }

  async convertLead(ctx: TenantContext, id: string) {
    const result = await this.repos.leads.convertToCustomer(ctx.orgId, id, ctx.actorUid);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'lead.convert',
      targetType: 'lead',
      targetId: id,
      details: { customerId: result.customer.id },
    });
    return result;
  }

  async archiveLead(ctx: TenantContext, id: string) {
    const archived = await this.repos.leads.update(ctx.orgId, id, { status: 'lost' });
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'lead.archive',
      targetType: 'lead',
      targetId: id,
    });
    return archived;
  }

  // Interactions
  listInteractions(ctx: TenantContext, filter: { customerId?: string; leadId?: string }, query?: PaginationQuery) {
    return this.repos.interactions.listByTarget(ctx.orgId, filter, query);
  }

  async createInteraction(ctx: TenantContext, input: CreateInteractionInput) {
    if (input.customerId) await this.ensureCustomerExists(ctx.orgId, input.customerId);
    if (input.leadId) {
      const lead = await this.repos.leads.getById(ctx.orgId, input.leadId);
      if (!lead) throw new NotFoundError('Lead not found');
    }
    return this.repos.interactions.create(ctx.orgId, ctx.actorUid, input);
  }

  // Invoices & Payments
  listInvoices(ctx: TenantContext, query?: InvoiceFilterQuery) {
    return this.repos.invoices.listFiltered(ctx.orgId, query);
  }

  async getInvoice(ctx: TenantContext, id: string) {
    const inv = await this.repos.invoices.getById(ctx.orgId, id);
    if (!inv) throw new NotFoundError('Invoice not found');
    return inv;
  }

  async createInvoice(ctx: TenantContext, input: CreateInvoiceInput) {
    await this.ensureCustomerExists(ctx.orgId, input.customerId);
    const inv = await this.repos.invoices.create(ctx.orgId, ctx.actorUid, input);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'invoice.create',
      targetType: 'invoice',
      targetId: inv.id,
      details: { invoiceNumber: inv.invoiceNumber, totalAmount: inv.totalAmount },
    });
    return inv;
  }

  async updateInvoice(ctx: TenantContext, id: string, patch: UpdateInvoiceInput, expectedVersion?: number) {
    const inv = await this.repos.invoices.recalculateAndUpdate(ctx.orgId, id, patch, expectedVersion);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'invoice.update',
      targetType: 'invoice',
      targetId: id,
    });
    return inv;
  }

  async cancelInvoice(ctx: TenantContext, id: string) {
    const inv = await this.repos.invoices.cancel(ctx.orgId, id);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'invoice.cancel',
      targetType: 'invoice',
      targetId: id,
    });
    return inv;
  }

  listPayments(ctx: TenantContext, filter: { invoiceId?: string }, query?: PaginationQuery) {
    return this.repos.payments.list(ctx.orgId, filter, query);
  }

  async recordPayment(ctx: TenantContext, input: CreatePaymentInput) {
    const result = await this.repos.invoices.recordPayment(ctx.orgId, ctx.actorUid, input);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'payment.record',
      targetType: 'payment',
      targetId: result.payment.id,
      details: { invoiceId: input.invoiceId, amount: input.amount },
    });
    return result;
  }

  // Meetings
  listMeetings(ctx: TenantContext, query?: MeetingFilterQuery) {
    return this.repos.meetings.listFiltered(ctx.orgId, query);
  }

  async getMeeting(ctx: TenantContext, id: string) {
    const m = await this.repos.meetings.getById(ctx.orgId, id);
    if (!m) throw new NotFoundError('Meeting not found');
    return m;
  }

  async createMeeting(ctx: TenantContext, input: CreateMeetingInput) {
    if (input.customerId) await this.ensureCustomerExists(ctx.orgId, input.customerId);
    const conflict = await this.repos.meetings.findConflict(ctx.orgId, input.startTime, input.endTime);
    if (conflict) {
      throw new ConflictError(`Scheduling conflict with meeting "${conflict.title}"`);
    }
    const meeting = await this.repos.meetings.create(ctx.orgId, ctx.actorUid, input);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'meeting.create',
      targetType: 'meeting',
      targetId: meeting.id,
    });
    return meeting;
  }

  async updateMeeting(ctx: TenantContext, id: string, patch: UpdateMeetingInput, expectedVersion?: number) {
    const existing = await this.getMeeting(ctx, id);
    const start = patch.startTime ?? existing.startTime;
    const end = patch.endTime ?? existing.endTime;
    if (new Date(end).getTime() <= new Date(start).getTime()) {
      throw new ValidationError('endTime must be after startTime');
    }
    if (patch.status !== 'cancelled') {
      const conflict = await this.repos.meetings.findConflict(ctx.orgId, start, end, id);
      if (conflict) {
        throw new ConflictError(`Scheduling conflict with meeting "${conflict.title}"`);
      }
    }
    return this.repos.meetings.update(ctx.orgId, id, patch, expectedVersion);
  }

  async cancelMeeting(ctx: TenantContext, id: string) {
    const updated = await this.repos.meetings.update(ctx.orgId, id, { status: 'cancelled' });
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'meeting.cancel',
      targetType: 'meeting',
      targetId: id,
    });
    return updated;
  }

  // Tasks
  listTasks(ctx: TenantContext, query?: TaskFilterQuery) {
    return this.repos.tasks.listFiltered(ctx.orgId, query);
  }

  async getTask(ctx: TenantContext, id: string) {
    const t = await this.repos.tasks.getById(ctx.orgId, id);
    if (!t) throw new NotFoundError('Task not found');
    return t;
  }

  async createTask(ctx: TenantContext, input: CreateTaskInput) {
    if (input.customerId) await this.ensureCustomerExists(ctx.orgId, input.customerId);
    if (input.assigneeUid) await this.ensureOrgMember(ctx.orgId, input.assigneeUid);
    return this.repos.tasks.create(ctx.orgId, ctx.actorUid, input);
  }

  async updateTask(ctx: TenantContext, id: string, patch: UpdateTaskInput, expectedVersion?: number) {
    if (patch.assigneeUid) await this.ensureOrgMember(ctx.orgId, patch.assigneeUid);
    return this.repos.tasks.update(ctx.orgId, id, patch, expectedVersion);
  }

  async deleteTask(ctx: TenantContext, id: string) {
    await this.repos.tasks.delete(ctx.orgId, id);
    await this.repos.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'task.delete',
      targetType: 'task',
      targetId: id,
    });
  }

  // Notifications (strictly scoped to caller's verified UID)
  listMyNotifications(ctx: TenantContext, query?: PaginationQuery & { unreadOnly?: boolean }) {
    return this.repos.notifications.listForUser(ctx.orgId, ctx.actorUid, query);
  }

  markNotificationRead(ctx: TenantContext, id: string) {
    return this.repos.notifications.markRead(ctx.orgId, ctx.actorUid, id);
  }
}
