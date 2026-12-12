import type { AgentResult, CrmAgent } from './agent.types.js';
import { createApprovalRequest } from '../approvals/approval.service.js';

export const emailAgent: CrmAgent = {
  name: 'email.agent',
  async handle(prompt: string, context?: Record<string, unknown>): Promise<AgentResult> {
    const draft = {
      subject: 'Follow-up from Synapse CRM',
      body: `Drafted in response to: "${prompt}"`,
      recipient: context?.recipient ?? 'customer@example.com',
    };

    const approval = await createApprovalRequest({
      agentName: 'email.agent',
      actionType: 'send_email',
      payload: draft,
      reason: 'Outbound customer emails require human approval before sending.',
    });

    return {
      agent: 'email.agent',
      reply: `Email drafted and queued for approval (${approval.id}).`,
      requiresApproval: true,
      approvalId: approval.id,
      data: draft,
    };
  },
};
