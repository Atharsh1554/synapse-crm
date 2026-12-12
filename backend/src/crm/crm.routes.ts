import { Router } from 'express';
import { requireActiveOrg, requireAuth, type TokenVerifier } from '../auth/auth.middleware.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import { createCrmControllers } from './crm.controllers.js';
import { CrmService, type CrmRepositories } from './crm.service.js';

export function crmRouter(deps: {
  verifier: TokenVerifier;
  orgRepo: OrganizationRepository;
  crmRepos: CrmRepositories;
}): Router {
  const { verifier, orgRepo, crmRepos } = deps;
  const r = Router();
  const c = createCrmControllers(new CrmService(crmRepos));
  const auth = requireAuth(verifier);
  const employee = [auth, requireActiveOrg(orgRepo, 'employee')];
  const manager = [auth, requireActiveOrg(orgRepo, 'manager')];
  const admin = [auth, requireActiveOrg(orgRepo, 'admin')];

  // Customers
  r.get('/customers', ...employee, c.listCustomers);
  r.get('/customers/:id', ...employee, c.getCustomer);
  r.post('/customers', ...employee, c.createCustomer);
  r.patch('/customers/:id', ...employee, c.updateCustomer);
  r.post('/customers/:id/archive', ...manager, c.archiveCustomer);
  r.get('/customers/:id/interactions', ...employee, c.listCustomerInteractions);

  // Leads
  r.get('/leads', ...employee, c.listLeads);
  r.get('/leads/:id', ...employee, c.getLead);
  r.post('/leads', ...employee, c.createLead);
  r.patch('/leads/:id', ...employee, c.updateLead);
  r.post('/leads/:id/assign', ...manager, c.assignLead);
  r.post('/leads/:id/convert', ...employee, c.convertLead);
  r.post('/leads/:id/archive', ...manager, c.archiveLead);

  // Interactions
  r.get('/interactions', ...employee, c.listInteractions);
  r.post('/interactions', ...employee, c.createInteraction);

  // Invoices
  r.get('/invoices', ...employee, c.listInvoices);
  r.get('/invoices/:id', ...employee, c.getInvoice);
  r.post('/invoices', ...manager, c.createInvoice);
  r.patch('/invoices/:id', ...manager, c.updateInvoice);
  r.post('/invoices/:id/cancel', ...admin, c.cancelInvoice);

  // Payments
  r.get('/payments', ...employee, c.listPayments);
  r.post('/payments', ...manager, c.recordPayment);

  // Meetings
  r.get('/meetings', ...employee, c.listMeetings);
  r.get('/meetings/:id', ...employee, c.getMeeting);
  r.post('/meetings', ...employee, c.createMeeting);
  r.patch('/meetings/:id', ...employee, c.updateMeeting);
  r.post('/meetings/:id/cancel', ...employee, c.cancelMeeting);

  // Tasks
  r.get('/tasks', ...employee, c.listTasks);
  r.get('/tasks/:id', ...employee, c.getTask);
  r.post('/tasks', ...employee, c.createTask);
  r.patch('/tasks/:id', ...employee, c.updateTask);
  r.delete('/tasks/:id', ...manager, c.deleteTask);

  // Notifications
  r.get('/notifications', ...employee, c.listNotifications);
  r.post('/notifications/:id/read', ...employee, c.markNotificationRead);

  return r;
}
