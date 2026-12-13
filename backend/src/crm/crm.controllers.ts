import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import type { TenantContext } from '../auth/tenant.guard.js';
import { param, parse } from '../common/validate.js';
import {
  createCustomerSchema,
  createInteractionSchema,
  createInvoiceSchema,
  createLeadSchema,
  createMeetingSchema,
  createPaymentSchema,
  createTaskSchema,
  CUSTOMER_STATUSES,
  docIdSchema,
  INVOICE_STATUSES,
  LEAD_PRIORITIES,
  LEAD_STATUSES,
  MEETING_STATUSES,
  paginationQuerySchema,
  TASK_PRIORITIES,
  TASK_STATUSES,
  updateCustomerSchema,
  updateInvoiceSchema,
  updateLeadSchema,
  updateMeetingSchema,
  updateTaskSchema,
} from '../schemas/index.js';
import type { CrmService } from './crm.service.js';

function ctxFrom(req: Request): TenantContext {
  const m = req.membership!;
  return { orgId: m.orgId, actorUid: m.uid, role: m.role };
}

function versionHeader(req: Request): number | undefined {
  const raw = req.header('if-match-version');
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

const customerFilterSchema = paginationQuerySchema.extend({
  status: z.enum(CUSTOMER_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
});

const leadFilterSchema = paginationQuerySchema.extend({
  status: z.enum(LEAD_STATUSES).optional(),
  priority: z.enum(LEAD_PRIORITIES).optional(),
  assignedUid: docIdSchema.optional(),
});

const interactionFilterSchema = paginationQuerySchema.extend({
  customerId: docIdSchema.optional(),
  leadId: docIdSchema.optional(),
});

const invoiceFilterSchema = paginationQuerySchema.extend({
  status: z.enum(INVOICE_STATUSES).optional(),
  customerId: docIdSchema.optional(),
});

const paymentFilterSchema = paginationQuerySchema.extend({
  invoiceId: docIdSchema.optional(),
});

const meetingFilterSchema = paginationQuerySchema.extend({
  status: z.enum(MEETING_STATUSES).optional(),
  customerId: docIdSchema.optional(),
});

const taskFilterSchema = paginationQuerySchema.extend({
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assigneeUid: docIdSchema.optional(),
});

export function createCrmControllers(service: CrmService) {
  return {
    // Customers
    listCustomers: wrap(async (req, res) => {
      const q = parse(customerFilterSchema, req.query);
      res.json({ data: await service.listCustomers(ctxFrom(req), q) });
    }),
    getCustomer: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.getCustomer(ctxFrom(req), id) });
    }),
    createCustomer: wrap(async (req, res) => {
      const input = parse(createCustomerSchema, req.body);
      res.status(201).json({ data: await service.createCustomer(ctxFrom(req), input) });
    }),
    updateCustomer: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      const patch = parse(updateCustomerSchema, req.body);
      res.json({ data: await service.updateCustomer(ctxFrom(req), id, patch, versionHeader(req)) });
    }),
    archiveCustomer: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.archiveCustomer(ctxFrom(req), id) });
    }),
    listCustomerInteractions: wrap(async (req, res) => {
      const customerId = parse(docIdSchema, param(req, 'id'));
      const q = parse(paginationQuerySchema, req.query);
      res.json({ data: await service.listInteractions(ctxFrom(req), { customerId }, q) });
    }),

    // Leads
    listLeads: wrap(async (req, res) => {
      const q = parse(leadFilterSchema, req.query);
      res.json({ data: await service.listLeads(ctxFrom(req), q) });
    }),
    getLead: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.getLead(ctxFrom(req), id) });
    }),
    createLead: wrap(async (req, res) => {
      const input = parse(createLeadSchema, req.body);
      res.status(201).json({ data: await service.createLead(ctxFrom(req), input) });
    }),
    updateLead: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      const patch = parse(updateLeadSchema, req.body);
      res.json({ data: await service.updateLead(ctxFrom(req), id, patch, versionHeader(req)) });
    }),
    assignLead: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      const { assignedUid } = parse(z.object({ assignedUid: docIdSchema.nullable() }).strict(), req.body);
      res.json({ data: await service.updateLead(ctxFrom(req), id, { assignedUid }) });
    }),
    convertLead: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.status(201).json({ data: await service.convertLead(ctxFrom(req), id) });
    }),
    archiveLead: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.archiveLead(ctxFrom(req), id) });
    }),

    // Interactions
    listInteractions: wrap(async (req, res) => {
      const q = parse(interactionFilterSchema, req.query);
      res.json({ data: await service.listInteractions(ctxFrom(req), { customerId: q.customerId, leadId: q.leadId }, q) });
    }),
    createInteraction: wrap(async (req, res) => {
      const input = parse(createInteractionSchema, req.body);
      res.status(201).json({ data: await service.createInteraction(ctxFrom(req), input) });
    }),

    // Invoices
    listInvoices: wrap(async (req, res) => {
      const q = parse(invoiceFilterSchema, req.query);
      res.json({ data: await service.listInvoices(ctxFrom(req), q) });
    }),
    getInvoice: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.getInvoice(ctxFrom(req), id) });
    }),
    createInvoice: wrap(async (req, res) => {
      const input = parse(createInvoiceSchema, req.body);
      res.status(201).json({ data: await service.createInvoice(ctxFrom(req), input) });
    }),
    updateInvoice: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      const patch = parse(updateInvoiceSchema, req.body);
      res.json({ data: await service.updateInvoice(ctxFrom(req), id, patch, versionHeader(req)) });
    }),
    cancelInvoice: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.cancelInvoice(ctxFrom(req), id) });
    }),

    // Payments
    listPayments: wrap(async (req, res) => {
      const q = parse(paymentFilterSchema, req.query);
      res.json({ data: await service.listPayments(ctxFrom(req), { invoiceId: q.invoiceId }, q) });
    }),
    recordPayment: wrap(async (req, res) => {
      const input = parse(createPaymentSchema, req.body);
      res.status(201).json({ data: await service.recordPayment(ctxFrom(req), input) });
    }),

    // Meetings
    listMeetings: wrap(async (req, res) => {
      const q = parse(meetingFilterSchema, req.query);
      res.json({ data: await service.listMeetings(ctxFrom(req), q) });
    }),
    getMeeting: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.getMeeting(ctxFrom(req), id) });
    }),
    createMeeting: wrap(async (req, res) => {
      const input = parse(createMeetingSchema, req.body);
      res.status(201).json({ data: await service.createMeeting(ctxFrom(req), input) });
    }),
    updateMeeting: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      const patch = parse(updateMeetingSchema, req.body);
      res.json({ data: await service.updateMeeting(ctxFrom(req), id, patch, versionHeader(req)) });
    }),
    cancelMeeting: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.cancelMeeting(ctxFrom(req), id) });
    }),

    // Tasks
    listTasks: wrap(async (req, res) => {
      const q = parse(taskFilterSchema, req.query);
      res.json({ data: await service.listTasks(ctxFrom(req), q) });
    }),
    getTask: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.getTask(ctxFrom(req), id) });
    }),
    createTask: wrap(async (req, res) => {
      const input = parse(createTaskSchema, req.body);
      res.status(201).json({ data: await service.createTask(ctxFrom(req), input) });
    }),
    updateTask: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      const patch = parse(updateTaskSchema, req.body);
      res.json({ data: await service.updateTask(ctxFrom(req), id, patch, versionHeader(req)) });
    }),
    deleteTask: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      await service.deleteTask(ctxFrom(req), id);
      res.status(204).end();
    }),

    // Notifications
    listNotifications: wrap(async (req, res) => {
      const q = parse(
        paginationQuerySchema.extend({
          unreadOnly: z
            .enum(['true', 'false'])
            .transform((v) => v === 'true')
            .optional(),
        }),
        req.query,
      );
      res.json({ data: await service.listMyNotifications(ctxFrom(req), q) });
    }),
    markNotificationRead: wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await service.markNotificationRead(ctxFrom(req), id) });
    }),
  };
}
