import type {
  AgentActionDoc,
  AgentRunDoc,
  AiConversationDoc,
  AiMessageDoc,
  ApprovalDoc,
  ApprovalStatus,
  AuditLogDoc,
  AutomationRuleDoc,
  CreateAgentActionInput,
  CreateAgentRunInput,
  CreateAiConversationInput,
  CreateAiMessageInput,
  CreateApprovalInput,
  CreateAutomationRuleInput,
  CreateCustomerInput,
  CreateEmailInput,
  CreateInteractionInput,
  CreateInvoiceInput,
  CreateLeadInput,
  CreateMeetingInput,
  CreateNotificationInput,
  CreatePaymentInput,
  CreateTaskInput,
  CustomerDoc,
  EmailDoc,
  IntegrationDoc,
  IntegrationPublicView,
  InteractionDoc,
  InvoiceDoc,
  LeadDoc,
  MeetingDoc,
  NotificationDoc,
  PaginatedResult,
  PaginationQuery,
  PaymentDoc,
  TaskDoc,
  TenantScopedDoc,
  UpdateCustomerInput,
  UpdateAutomationRuleInput,
  UpdateEmailInput,
  UpdateInvoiceInput,
  UpdateLeadInput,
  UpdateMeetingInput,
  UpdateTaskInput,
  UpsertIntegrationInput,
} from '../schemas/index.js';

export interface CrudOrgRepository<T extends TenantScopedDoc, TCreate, TUpdate> {
  create(orgId: string, actorUid: string, input: TCreate): Promise<T>;
  getById(orgId: string, id: string): Promise<T | null>;
  list(orgId: string, query?: PaginationQuery): Promise<PaginatedResult<T>>;
  update(orgId: string, id: string, patch: TUpdate, expectedVersion?: number): Promise<T>;
  delete(orgId: string, id: string): Promise<void>;
}

export interface CustomerFilterQuery extends PaginationQuery {
  status?: CustomerDoc['status'];
  search?: string;
}

export interface CustomerRepository extends CrudOrgRepository<CustomerDoc, CreateCustomerInput, UpdateCustomerInput> {
  findByEmail(orgId: string, email: string): Promise<CustomerDoc | null>;
  listFiltered(orgId: string, query?: CustomerFilterQuery): Promise<PaginatedResult<CustomerDoc>>;
}

export interface LeadFilterQuery extends PaginationQuery {
  status?: LeadDoc['status'];
  priority?: LeadDoc['priority'];
  assignedUid?: string;
}

export interface LeadRepository extends CrudOrgRepository<LeadDoc, CreateLeadInput, UpdateLeadInput> {
  listFiltered(orgId: string, query?: LeadFilterQuery): Promise<PaginatedResult<LeadDoc>>;
  convertToCustomer(orgId: string, leadId: string, actorUid: string): Promise<{ lead: LeadDoc; customer: CustomerDoc }>;
}

export interface InteractionRepository {
  create(orgId: string, actorUid: string, input: CreateInteractionInput): Promise<InteractionDoc>;
  listByCustomer(orgId: string, customerId: string, query?: PaginationQuery): Promise<PaginatedResult<InteractionDoc>>;
  listByTarget(
    orgId: string,
    filter: { customerId?: string; leadId?: string },
    query?: PaginationQuery,
  ): Promise<PaginatedResult<InteractionDoc>>;
}

export type EmailRepository = CrudOrgRepository<EmailDoc, CreateEmailInput, UpdateEmailInput>;

export interface InvoiceFilterQuery extends PaginationQuery {
  status?: InvoiceDoc['status'];
  customerId?: string;
}

export interface InvoiceRepository extends CrudOrgRepository<InvoiceDoc, CreateInvoiceInput, UpdateInvoiceInput> {
  listFiltered(orgId: string, query?: InvoiceFilterQuery): Promise<PaginatedResult<InvoiceDoc>>;
  recalculateAndUpdate(orgId: string, id: string, patch: UpdateInvoiceInput, expectedVersion?: number): Promise<InvoiceDoc>;
  cancel(orgId: string, id: string): Promise<InvoiceDoc>;
  recordPayment(orgId: string, actorUid: string, input: CreatePaymentInput): Promise<{ invoice: InvoiceDoc; payment: PaymentDoc }>;
  listOverdue(orgId: string, query?: PaginationQuery): Promise<PaginatedResult<InvoiceDoc>>;
}

export interface PaymentRepository {
  listByInvoice(orgId: string, invoiceId: string, query?: PaginationQuery): Promise<PaginatedResult<PaymentDoc>>;
  list(orgId: string, filter?: { invoiceId?: string }, query?: PaginationQuery): Promise<PaginatedResult<PaymentDoc>>;
}

export interface MeetingFilterQuery extends PaginationQuery {
  status?: MeetingDoc['status'];
  customerId?: string;
}

export interface MeetingRepository extends CrudOrgRepository<MeetingDoc, CreateMeetingInput, UpdateMeetingInput> {
  listFiltered(orgId: string, query?: MeetingFilterQuery): Promise<PaginatedResult<MeetingDoc>>;
  findConflict(orgId: string, startTime: string, endTime: string, excludeMeetingId?: string): Promise<MeetingDoc | null>;
}

export interface TaskFilterQuery extends PaginationQuery {
  status?: TaskDoc['status'];
  priority?: TaskDoc['priority'];
  assigneeUid?: string;
}

export interface TaskRepository extends CrudOrgRepository<TaskDoc, CreateTaskInput, UpdateTaskInput> {
  listFiltered(orgId: string, query?: TaskFilterQuery): Promise<PaginatedResult<TaskDoc>>;
}

export interface NotificationFilterQuery extends PaginationQuery {
  unreadOnly?: boolean;
}

export interface NotificationRepository {
  create(orgId: string, actorUid: string, input: CreateNotificationInput): Promise<NotificationDoc>;
  listForUser(orgId: string, userId: string, query?: NotificationFilterQuery): Promise<PaginatedResult<NotificationDoc>>;
  markRead(orgId: string, userId: string, notificationId: string): Promise<NotificationDoc>;
  markAllRead(orgId: string, userId: string): Promise<{ updatedCount: number }>;
}

export interface IntegrationRepository {
  upsert(orgId: string, actorUid: string, input: UpsertIntegrationInput): Promise<IntegrationPublicView>;
  listPublic(orgId: string): Promise<IntegrationPublicView[]>;
  getWithSecretsServerOnly(orgId: string, provider: IntegrationDoc['provider']): Promise<IntegrationDoc | null>;
  updateSyncState(
    orgId: string,
    provider: IntegrationDoc['provider'],
    patch: { status?: IntegrationDoc['status']; syncCursor?: string | null; lastSyncedAt?: string | null; lastError?: string | null },
  ): Promise<void>;
  disconnect(orgId: string, provider: IntegrationDoc['provider']): Promise<void>;
}

export interface AiConversationRepository {
  createConversation(orgId: string, actorUid: string, input: CreateAiConversationInput): Promise<AiConversationDoc>;
  getConversation(orgId: string, conversationId: string): Promise<AiConversationDoc | null>;
  listConversations(orgId: string, userId: string, query?: PaginationQuery): Promise<PaginatedResult<AiConversationDoc>>;
  addMessage(orgId: string, conversationId: string, actorUid: string, input: CreateAiMessageInput): Promise<AiMessageDoc>;
  listMessages(orgId: string, conversationId: string, query?: PaginationQuery): Promise<PaginatedResult<AiMessageDoc>>;
}

export interface AgentLogRepository {
  createRun(orgId: string, actorUid: string, input: CreateAgentRunInput): Promise<AgentRunDoc>;
  updateRunStatus(orgId: string, runId: string, status: AgentRunDoc['status'], errorMessage?: string | null): Promise<AgentRunDoc>;
  createAction(orgId: string, actorUid: string, input: CreateAgentActionInput): Promise<AgentActionDoc>;
  listRuns(
    orgId: string,
    query?: PaginationQuery & { status?: AgentRunDoc['status'] },
  ): Promise<PaginatedResult<AgentRunDoc>>;
  getRunById(orgId: string, runId: string): Promise<AgentRunDoc | null>;
  listActionsForRun(orgId: string, runId: string, query?: PaginationQuery): Promise<PaginatedResult<AgentActionDoc>>;
  getRunWithActions(orgId: string, runId: string): Promise<{ run: AgentRunDoc; actions: AgentActionDoc[] } | null>;
}

export type AutomationRuleRepository = CrudOrgRepository<
  AutomationRuleDoc,
  CreateAutomationRuleInput,
  UpdateAutomationRuleInput
>;

export interface ApprovalRepository {
  create(orgId: string, actorUid: string, input: CreateApprovalInput): Promise<ApprovalDoc>;
  getById(orgId: string, id: string): Promise<ApprovalDoc | null>;
  listByStatus(orgId: string, status?: ApprovalStatus, query?: PaginationQuery): Promise<PaginatedResult<ApprovalDoc>>;
  transition(
    orgId: string,
    id: string,
    expectedStatus: ApprovalStatus,
    nextStatus: ApprovalStatus,
    actorUid: string,
    error?: string | null,
    options?: { executionLeaseId?: string | null; expectedLeaseId?: string | null },
  ): Promise<ApprovalDoc>;
}

export interface AuditLogWriter {
  record(
    orgId: string,
    entry: {
      actorUid: string;
      action: string;
      targetType?: string;
      targetId?: string;
      details?: Record<string, unknown>;
    },
  ): Promise<void>;
}

export interface AuditLogRepository extends AuditLogWriter {
  list(orgId: string, query?: PaginationQuery): Promise<PaginatedResult<AuditLogDoc>>;
}
