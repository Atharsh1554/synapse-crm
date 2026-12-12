import type { AgentResult, CrmAgent } from './agent.types.js';
import { createApprovalRequest } from '../approvals/approval.service.js';

export const invoiceAgent: CrmAgent = {
  name: 'invoice.agent',
  async handle(prompt: string, context?: Record<string, unknown>): Promise<AgentResult> {
    const invoiceDraft = {
      invoiceNumber: `INV-${Date.now()}`,
      amount: context?.amount ?? 1500,
      currency: 'USD',
      note: prompt,
    };

    const approval = await createApprovalRequest({
      agentName: 'invoice.agent',
      actionType: 'issue_invoice',
      payload: invoiceDraft,
      reason: 'Issuing financial invoices requires human approval.',
    });

    return {
      agent: 'invoice.agent',
      reply: `Invoice ${invoiceDraft.invoiceNumber} prepared and awaiting approval (${approval.id}).`,
      requiresApproval: true,
      approvalId: approval.id,
      data: invoiceDraft,
    };
  },
};
