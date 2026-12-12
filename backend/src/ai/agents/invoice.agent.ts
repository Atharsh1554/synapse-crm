import { randomUUID } from 'node:crypto';
import type { TenantContext } from '../../auth/tenant.guard.js';
import {
  approvalExpiryIso,
  type SpecializedAgent,
  type SpecializedAgentDeps,
  type SpecializedAgentOutput,
} from './specialized.types.js';

interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  customerId: string;
  totalAmount: number;
  amountPaid: number;
  currency: string;
  status: string;
  dueDate: string;
}

interface PaymentRecord {
  id: string;
  invoiceId: string;
  amount: number;
  currency: string;
}

export class InvoiceSpecializedAgent implements SpecializedAgent {
  readonly name = 'invoice.agent' as const;

  constructor(private readonly deps: SpecializedAgentDeps) {}

  async run(ctx: TenantContext, prompt: string, runId: string): Promise<SpecializedAgentOutput> {
    const [invRes, payRes] = (await Promise.all([
      this.deps.tools.execute(
        ctx,
        'list_invoices',
        { limit: 50 },
        { runId, agentName: this.name, agentLogs: this.deps.agentLogs },
      ),
      this.deps.tools.execute(
        ctx,
        'list_payments',
        { limit: 50 },
        { runId, agentName: this.name, agentLogs: this.deps.agentLogs },
      ),
    ])) as [{ items: InvoiceRecord[] }, { items: PaymentRecord[] }];

    const invoices = invRes.items;
    const payments = payRes.items;
    const nowMs = Date.now();

    const overdue = invoices.filter(
      (i) =>
        i.status === 'overdue' ||
        ((i.status === 'sent' || i.status === 'draft') && new Date(i.dueDate).getTime() < nowMs && i.amountPaid < i.totalAmount),
    );

    const totalOutstanding =
      Math.round(
        invoices
          .filter((i) => i.status !== 'cancelled' && i.status !== 'paid')
          .reduce((sum, i) => sum + Math.max(0, i.totalAmount - (i.amountPaid ?? 0)), 0) * 100,
      ) / 100;

    const totalPaid =
      Math.round(payments.reduce((sum, p) => sum + (p.amount ?? 0), 0) * 100) / 100;

    const proposedApprovals: SpecializedAgentOutput['proposedApprovals'] = [];
    if (/\b(remind|reminder|send|follow[- ]?up)\b/i.test(prompt) && overdue.length > 0) {
      const target = overdue[0];
      const outstanding = Math.round((target.totalAmount - (target.amountPaid ?? 0)) * 100) / 100;
      const approval = await this.deps.approvals.create(ctx.orgId, ctx.actorUid, {
        runId,
        agentName: this.name,
        actionType: 'send_payment_reminder',
        idempotencyKey: `inv-rem-${runId}-${randomUUID().slice(0, 8)}`,
        payload: {
          invoiceId: target.id,
          invoiceNumber: target.invoiceNumber,
          customerId: target.customerId,
          outstandingAmount: outstanding,
          currency: target.currency,
          subject: `Payment reminder for ${target.invoiceNumber}`,
          bodyText: `Friendly reminder: invoice ${target.invoiceNumber} has an outstanding balance of ${outstanding} ${target.currency}.`,
        },
        reason: 'Sending payment reminders to customers requires human approval.',
        expiresAt: approvalExpiryIso(24),
      });
      proposedApprovals.push({
        id: approval.id,
        actionType: approval.actionType,
        status: approval.status,
        reason: approval.reason,
        expiresAt: approval.expiresAt,
      });
    }

    const summary =
      `Analyzed ${invoices.length} invoice(s) and ${payments.length} payment(s): ` +
      `${overdue.length} overdue, $${totalOutstanding.toLocaleString()} total outstanding, $${totalPaid.toLocaleString()} collected.` +
      (proposedApprovals.length > 0 ? ` Queued ${proposedApprovals.length} PENDING payment reminder approval(s).` : '');

    return {
      agent: this.name,
      summary,
      retrievedSummary: {
        totalInvoices: invoices.length,
        overdueCount: overdue.length,
        totalOutstanding,
        totalPaid,
        overdueInvoices: overdue.slice(0, 10).map((i) => ({
          id: i.id,
          invoiceNumber: i.invoiceNumber,
          outstanding: Math.round((i.totalAmount - (i.amountPaid ?? 0)) * 100) / 100,
          dueDate: i.dueDate,
        })),
      },
      proposedApprovals,
      toolCallsUsed: 2,
    };
  }
}
