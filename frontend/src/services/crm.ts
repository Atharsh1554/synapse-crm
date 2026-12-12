import { api } from './api';

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  company?: string | null;
  status: 'lead' | 'active' | 'inactive' | 'churned' | 'vip';
  notes?: string | null;
  lifetimeValue: number;
  version: number;
}

export interface Lead {
  id: string;
  name: string;
  email: string;
  company?: string | null;
  source: string;
  status: 'new' | 'contacted' | 'qualified' | 'proposal' | 'won' | 'lost';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  estimatedValue: number;
  convertedCustomerId: string | null;
  version: number;
}

export interface Interaction {
  id: string;
  customerId?: string | null;
  leadId?: string | null;
  type: 'call' | 'email' | 'meeting' | 'note' | 'task';
  summary: string;
  occurredAt: string;
}

export interface Invoice {
  id: string;
  customerId: string;
  invoiceNumber: string;
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  amountPaid: number;
  currency: string;
  status: 'draft' | 'pending_approval' | 'sent' | 'paid' | 'overdue' | 'cancelled';
  dueDate: string;
  version: number;
}

export interface Meeting {
  id: string;
  customerId?: string | null;
  title: string;
  description?: string | null;
  startTime: string;
  endTime: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'rescheduled';
  version: number;
}

export interface Task {
  id: string;
  customerId?: string | null;
  title: string;
  description?: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'done' | 'blocked';
  dueDate?: string | null;
  version: number;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

async function unwrap<T>(promise: Promise<{ data: { data: T } }>): Promise<T> {
  const res = await promise;
  return res.data.data;
}

export const crmApi = {
  customers: {
    list: (params?: { status?: string; search?: string; cursor?: string; limit?: number }) =>
      unwrap<Paginated<Customer>>(api.get('/customers', { params })),
    create: (body: { name: string; email: string; company?: string; phone?: string; status?: string }) =>
      unwrap<Customer>(api.post('/customers', body)),
    archive: (id: string) => unwrap<Customer>(api.post(`/customers/${id}/archive`)),
    interactions: (id: string) => unwrap<Paginated<Interaction>>(api.get(`/customers/${id}/interactions`)),
  },
  leads: {
    list: (params?: { status?: string; priority?: string; cursor?: string; limit?: number }) =>
      unwrap<Paginated<Lead>>(api.get('/leads', { params })),
    create: (body: { name: string; email: string; company?: string; source?: string; priority?: string; estimatedValue?: number }) =>
      unwrap<Lead>(api.post('/leads', body)),
    update: (id: string, body: Partial<Lead>) => unwrap<Lead>(api.patch(`/leads/${id}`, body)),
    convert: (id: string) => unwrap<{ lead: Lead; customer: Customer }>(api.post(`/leads/${id}/convert`)),
    archive: (id: string) => unwrap<Lead>(api.post(`/leads/${id}/archive`)),
  },
  interactions: {
    create: (body: { customerId?: string; leadId?: string; type: Interaction['type']; summary: string }) =>
      unwrap<Interaction>(api.post('/interactions', body)),
  },
  invoices: {
    list: (params?: { status?: string; cursor?: string; limit?: number }) =>
      unwrap<Paginated<Invoice>>(api.get('/invoices', { params })),
    create: (body: {
      customerId: string;
      invoiceNumber?: string;
      lineItems: { description: string; quantity: number; unitPrice: number }[];
      taxRatePercent: number;
      discountAmount: number;
      dueDate: string;
    }) => unwrap<Invoice>(api.post('/invoices', body)),
    cancel: (id: string) => unwrap<Invoice>(api.post(`/invoices/${id}/cancel`)),
  },
  payments: {
    record: (body: { invoiceId: string; amount: number; method?: string; reference?: string }) =>
      unwrap<{ invoice: Invoice }>(api.post('/payments', body)),
  },
  meetings: {
    list: (params?: { status?: string; cursor?: string; limit?: number }) =>
      unwrap<Paginated<Meeting>>(api.get('/meetings', { params })),
    create: (body: { title: string; description?: string; startTime: string; endTime: string; customerId?: string }) =>
      unwrap<Meeting>(api.post('/meetings', body)),
    cancel: (id: string) => unwrap<Meeting>(api.post(`/meetings/${id}/cancel`)),
  },
  tasks: {
    list: (params?: { status?: string; priority?: string; cursor?: string; limit?: number }) =>
      unwrap<Paginated<Task>>(api.get('/tasks', { params })),
    create: (body: { title: string; description?: string; priority?: string; dueDate?: string }) =>
      unwrap<Task>(api.post('/tasks', body)),
    update: (id: string, body: Partial<Task>) => unwrap<Task>(api.patch(`/tasks/${id}`, body)),
    remove: (id: string) => api.delete(`/tasks/${id}`),
  },
  notifications: {
    list: (params?: { cursor?: string; limit?: number }) =>
      unwrap<Paginated<NotificationItem>>(api.get('/notifications', { params })),
    markRead: (id: string) => unwrap<NotificationItem>(api.post(`/notifications/${id}/read`)),
  },
};
