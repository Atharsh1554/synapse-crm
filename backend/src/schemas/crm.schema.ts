import { z } from 'zod';
import { currencySchema, docIdSchema, isoDateTimeSchema, type TenantScopedDoc } from './common.schema.js';

// Organization Settings
export const orgSettingsSchema = z
  .object({
    timezone: z.string().trim().min(1).max(64).default('UTC'),
    defaultCurrency: currencySchema,
    aiApprovalRequired: z.boolean().default(true),
    invoicePrefix: z.string().trim().min(1).max(16).default('INV'),
  })
  .strict();

export type OrgSettings = z.infer<typeof orgSettingsSchema>;

// Customers
export const CUSTOMER_STATUSES = ['lead', 'active', 'inactive', 'churned', 'vip'] as const;
export const createCustomerSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().toLowerCase().email().max(254),
    phone: z.string().trim().max(40).nullable().optional(),
    company: z.string().trim().max(200).nullable().optional(),
    status: z.enum(CUSTOMER_STATUSES).default('active'),
    notes: z.string().trim().max(5000).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
    lastInteractionAt: isoDateTimeSchema.nullable().optional(),
  })
  .strict();

export const updateCustomerSchema = createCustomerSchema.partial().strict();
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export interface CustomerDoc extends TenantScopedDoc, CreateCustomerInput {
  lifetimeValue: number;
}

// Leads
export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'] as const;
export const LEAD_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const createLeadSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().toLowerCase().email().max(254),
    phone: z.string().trim().max(40).nullable().optional(),
    company: z.string().trim().max(200).nullable().optional(),
    source: z.string().trim().min(1).max(100).default('manual'),
    status: z.enum(LEAD_STATUSES).default('new'),
    priority: z.enum(LEAD_PRIORITIES).default('medium'),
    estimatedValue: z.number().min(0).max(100_000_000).default(0),
    followUpAt: isoDateTimeSchema.nullable().optional(),
    assignedUid: docIdSchema.nullable().optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
  })
  .strict();

export const updateLeadSchema = createLeadSchema.partial().strict();
export type CreateLeadInput = z.infer<typeof createLeadSchema>;
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;
export interface LeadDoc extends TenantScopedDoc, CreateLeadInput {
  convertedCustomerId: string | null;
}

// Interactions
export const INTERACTION_TYPES = ['call', 'email', 'meeting', 'note', 'task'] as const;
export const createInteractionSchema = z
  .object({
    customerId: docIdSchema.nullable().optional(),
    leadId: docIdSchema.nullable().optional(),
    type: z.enum(INTERACTION_TYPES),
    summary: z.string().trim().min(1).max(2000),
    occurredAt: isoDateTimeSchema.optional(),
  })
  .strict()
  .refine((v) => Boolean(v.customerId || v.leadId), {
    message: 'Either customerId or leadId is required',
  });
export type CreateInteractionInput = z.infer<typeof createInteractionSchema>;
export interface InteractionDoc extends TenantScopedDoc, CreateInteractionInput {
  occurredAt: string;
}

// Emails
export const EMAIL_DIRECTIONS = ['inbound', 'outbound'] as const;
export const EMAIL_STATUSES = ['received', 'draft', 'pending_approval', 'approved', 'sent', 'failed'] as const;
export const EMAIL_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export const createEmailSchema = z
  .object({
    customerId: docIdSchema.nullable().optional(),
    direction: z.enum(EMAIL_DIRECTIONS),
    from: z.string().trim().email().max(254),
    to: z.array(z.string().trim().email().max(254)).min(1).max(20),
    subject: z.string().trim().min(1).max(500),
    bodyText: z.string().max(100_000),
    status: z.enum(EMAIL_STATUSES).default('draft'),
    priority: z.enum(EMAIL_PRIORITIES).default('normal'),
    aiDrafted: z.boolean().default(false),
    aiSummary: z.string().max(2000).nullable().optional(),
    gmailMessageId: z.string().max(255).nullable().optional(),
    gmailThreadId: z.string().max(255).nullable().optional(),
  })
  .strict();
export const updateEmailSchema = createEmailSchema.partial().strict();
export type CreateEmailInput = z.infer<typeof createEmailSchema>;
export type UpdateEmailInput = z.infer<typeof updateEmailSchema>;
export interface EmailDoc extends TenantScopedDoc, CreateEmailInput {
  sentAt: string | null;
}

// Invoices & Payments
export const INVOICE_STATUSES = ['draft', 'pending_approval', 'sent', 'paid', 'overdue', 'cancelled'] as const;
export const invoiceLineItemSchema = z
  .object({
    description: z.string().trim().min(1).max(300),
    quantity: z.number().positive().max(100_000),
    unitPrice: z.number().min(0).max(100_000_000),
  })
  .strict();

export const createInvoiceSchema = z
  .object({
    customerId: docIdSchema,
    invoiceNumber: z.string().trim().min(1).max(64).optional(),
    lineItems: z.array(invoiceLineItemSchema).min(1).max(100),
    taxRatePercent: z.number().min(0).max(100).default(0),
    discountAmount: z.number().min(0).max(100_000_000).default(0),
    currency: currencySchema,
    dueDate: isoDateTimeSchema,
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const updateInvoiceSchema = createInvoiceSchema
  .partial()
  .extend({ status: z.enum(INVOICE_STATUSES).optional() })
  .strict();

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;
export interface InvoiceDoc extends TenantScopedDoc {
  customerId: string;
  invoiceNumber: string;
  lineItems: z.infer<typeof invoiceLineItemSchema>[];
  subtotal: number;
  taxRatePercent: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  amountPaid: number;
  currency: string;
  status: (typeof INVOICE_STATUSES)[number];
  dueDate: string;
  paidAt: string | null;
  pdfStoragePath: string | null;
  notes: string | null;
}

export const PAYMENT_METHODS = ['card', 'bank_transfer', 'cash', 'other'] as const;
export const createPaymentSchema = z
  .object({
    invoiceId: docIdSchema,
    amount: z.number().positive().max(100_000_000),
    currency: currencySchema,
    method: z.enum(PAYMENT_METHODS).default('bank_transfer'),
    reference: z.string().trim().max(128).nullable().optional(),
    paidAt: isoDateTimeSchema.optional(),
  })
  .strict();
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export interface PaymentDoc extends TenantScopedDoc, CreatePaymentInput {
  customerId: string;
  paidAt: string;
}

// Meetings
export const MEETING_STATUSES = ['scheduled', 'completed', 'cancelled', 'rescheduled'] as const;
export const createMeetingSchema = z
  .object({
    customerId: docIdSchema.nullable().optional(),
    title: z.string().trim().min(1).max(255),
    description: z.string().trim().max(4000).nullable().optional(),
    startTime: isoDateTimeSchema,
    endTime: isoDateTimeSchema,
    attendees: z.array(z.string().trim().email().max(254)).max(50).default([]),
    meetingLink: z.string().trim().url().max(500).nullable().optional(),
    googleEventId: z.string().max(255).nullable().optional(),
    status: z.enum(MEETING_STATUSES).default('scheduled'),
  })
  .strict()
  .refine((v) => new Date(v.endTime).getTime() > new Date(v.startTime).getTime(), {
    message: 'endTime must be after startTime',
  });
export const updateMeetingSchema = z
  .object({
    customerId: docIdSchema.nullable().optional(),
    title: z.string().trim().min(1).max(255).optional(),
    description: z.string().trim().max(4000).nullable().optional(),
    startTime: isoDateTimeSchema.optional(),
    endTime: isoDateTimeSchema.optional(),
    attendees: z.array(z.string().trim().email().max(254)).max(50).optional(),
    meetingLink: z.string().trim().url().max(500).nullable().optional(),
    googleEventId: z.string().max(255).nullable().optional(),
    status: z.enum(MEETING_STATUSES).optional(),
  })
  .strict();
export type CreateMeetingInput = z.infer<typeof createMeetingSchema>;
export type UpdateMeetingInput = z.infer<typeof updateMeetingSchema>;
export type MeetingDoc = TenantScopedDoc & CreateMeetingInput;

// Tasks
export const TASK_STATUSES = ['todo', 'in_progress', 'done', 'blocked'] as const;
export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const createTaskSchema = z
  .object({
    customerId: docIdSchema.nullable().optional(),
    title: z.string().trim().min(1).max(255),
    description: z.string().trim().max(4000).nullable().optional(),
    priority: z.enum(TASK_PRIORITIES).default('medium'),
    status: z.enum(TASK_STATUSES).default('todo'),
    dueDate: isoDateTimeSchema.nullable().optional(),
    assigneeUid: docIdSchema.nullable().optional(),
    aiGenerated: z.boolean().default(false),
  })
  .strict();
export const updateTaskSchema = createTaskSchema.partial().strict();
export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type TaskDoc = TenantScopedDoc & CreateTaskInput;

// Notifications
export const NOTIFICATION_TYPES = [
  'approval_required',
  'approval_pending',
  'approval_completed',
  'approval_failed',
  'invoice_overdue',
  'payment_received',
  'new_lead',
  'task_assigned',
  'task_deadline',
  'meeting_reminder',
  'daily_briefing',
  'automation_event',
  'agent_completed',
  'system',
] as const;
export const createNotificationSchema = z
  .object({
    userId: docIdSchema,
    type: z.enum(NOTIFICATION_TYPES),
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(1000),
    linkPath: z.string().trim().max(200).nullable().optional(),
    dedupeKey: z.string().trim().min(4).max(128).optional(),
  })
  .strict();
export type CreateNotificationInput = z.infer<typeof createNotificationSchema>;
export interface NotificationDoc extends TenantScopedDoc, CreateNotificationInput {
  read: boolean;
  readAt: string | null;
}
