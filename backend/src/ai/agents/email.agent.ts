import { randomUUID } from 'node:crypto';
import type { TenantContext } from '../../auth/tenant.guard.js';
import { wrapUntrustedInput } from '../prompts/system.prompts.js';
import {
  approvalExpiryIso,
  type SpecializedAgent,
  type SpecializedAgentDeps,
  type SpecializedAgentOutput,
} from './specialized.types.js';

interface EmailRecord {
  id: string;
  direction: string;
  from: string;
  to: string[];
  subject: string;
  status: string;
  priority: string;
}

export class EmailSpecializedAgent implements SpecializedAgent {
  readonly name = 'email.agent' as const;

  constructor(private readonly deps: SpecializedAgentDeps) {}

  async run(ctx: TenantContext, prompt: string, runId: string): Promise<SpecializedAgentOutput> {
    const res = (await this.deps.tools.execute(
      ctx,
      'list_emails',
      { limit: 25 },
      { runId, agentName: this.name, agentLogs: this.deps.agentLogs },
    )) as { items: EmailRecord[] };

    const emails = res.items;
    const inboundUnanswered = emails.filter((e) => e.direction === 'inbound' && e.status === 'received');
    const highPriority = emails.filter((e) => e.priority === 'high' || e.priority === 'urgent');

    const publicIntegrations = this.deps.integrations
      ? await this.deps.integrations.listPublic(ctx.orgId)
      : [];
    const gmailIntegration = publicIntegrations.find((i) => i.provider === 'gmail');
    const gmailConnected = gmailIntegration?.status === 'connected';

    const safeSubjects = emails.slice(0, 5).map((e) => ({
      id: e.id,
      direction: e.direction,
      priority: e.priority,
      status: e.status,
      subject: wrapUntrustedInput('untrusted_email_subject', e.subject),
    }));

    const proposedApprovals: SpecializedAgentOutput['proposedApprovals'] = [];
    const wantsDraftOrSend = /\b(send|reply|draft|follow[- ]?up|remind)\b/i.test(prompt);

    if (wantsDraftOrSend) {
      const target = inboundUnanswered[0] ?? emails[0];
      const safeTargetSubject = target
        ? target.subject.replace(/<\/?untrusted_[^>]+>/gi, '').replace(/[\r\n]+/g, ' ').slice(0, 120)
        : '';
      const approval = await this.deps.approvals.create(ctx.orgId, ctx.actorUid, {
        runId,
        agentName: this.name,
        actionType: 'send_email',
        idempotencyKey: `email-${runId}-${randomUUID().slice(0, 8)}`,
        payload: {
          to: target ? [target.from] : [],
          subject: target ? `Re: ${safeTargetSubject}` : 'Follow-up from Synapse CRM',
          bodyText: 'Draft prepared for human review. Note: Gmail OAuth integration is pending Phase 11.',
          note: 'Gmail OAuth not connected; approval saves approved draft without live delivery.',
        },
        reason: 'Outbound email communications require explicit human approval before sending.',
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
      `Retrieved ${emails.length} authorized email record(s) (${inboundUnanswered.length} unanswered inbound, ${highPriority.length} high/urgent priority).` +
      (proposedApprovals.length > 0
        ? ` Created ${proposedApprovals.length} PENDING approval request(s) for email review.`
        : '') +
      (gmailConnected
        ? ` Gmail connected (${gmailIntegration?.accountEmail}).`
        : ' Gmail OAuth is not connected; only stored CRM email records were inspected.');

    return {
      agent: this.name,
      summary,
      retrievedSummary: {
        gmailConnected,
        totalEmails: emails.length,
        unansweredInboundCount: inboundUnanswered.length,
        highPriorityCount: highPriority.length,
        recent: safeSubjects,
      },
      proposedApprovals,
      toolCallsUsed: 1,
    };
  }
}
