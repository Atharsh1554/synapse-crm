import { randomUUID } from 'node:crypto';
import type { TenantContext } from '../auth/tenant.guard.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../common/errors.js';
import type { CrmService } from '../crm/crm.service.js';
import { computeApprovalPayloadHash } from '../firebase/firestore.ai.repository.js';
import type { GoogleCalendarIntegrationService } from '../integrations/calendar.service.js';
import type { GmailIntegrationService } from '../integrations/gmail.service.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import { hasAtLeast } from '../organizations/roles.js';
import type {
  ApprovalRepository,
  AuditLogWriter,
  EmailRepository,
  IntegrationRepository,
} from '../repositories/crm.repositories.js';
import type { ApprovalDoc, ApprovalStatus } from '../schemas/ai.schema.js';
import type { PaginationQuery } from '../schemas/common.schema.js';

export class ApprovalExecutionService {
  constructor(
    private readonly approvals: ApprovalRepository,
    private readonly crmService: CrmService,
    private readonly emails: EmailRepository,
    private readonly audit: AuditLogWriter,
    private readonly orgRepo?: OrganizationRepository,
    private readonly integrations?: IntegrationRepository,
    private readonly gmail?: GmailIntegrationService,
    private readonly calendar?: GoogleCalendarIntegrationService,
  ) {}

  list(ctx: TenantContext, status?: ApprovalStatus, query?: PaginationQuery) {
    return this.approvals.listByStatus(ctx.orgId, status, query);
  }

  async getById(ctx: TenantContext, id: string): Promise<ApprovalDoc> {
    const doc = await this.approvals.getById(ctx.orgId, id);
    if (!doc) throw new NotFoundError('Approval request not found');
    return doc;
  }

  private async revalidateApprover(ctx: TenantContext, approval: ApprovalDoc): Promise<void> {
    if (approval.createdBy === ctx.actorUid) {
      throw new ForbiddenError('Users cannot approve their own proposed actions');
    }
    if (this.orgRepo) {
      const member = await this.orgRepo.getMember(ctx.orgId, ctx.actorUid);
      const minRole = approval.actionType === 'archive_customer' ? 'admin' : 'manager';
      if (!member || !hasAtLeast(member.role, minRole)) {
        throw new ForbiddenError('Approver no longer holds the required organization role');
      }
    }
  }

  private verifyPayloadIntegrity(ctx: TenantContext, approval: ApprovalDoc): void {
    if (approval.payloadHash) {
      const expected = computeApprovalPayloadHash(ctx.orgId, approval.actionType, approval.payload);
      if (approval.payloadHash !== expected) {
        throw new ConflictError('Approval payload integrity check failed');
      }
    }
  }

  private async isProviderConnected(orgId: string, provider: 'gmail' | 'google_calendar'): Promise<boolean> {
    if (!this.integrations) return false;
    const doc = await this.integrations.getWithSecretsServerOnly(orgId, provider);
    return Boolean(doc && doc.status === 'connected' && doc.encryptedRefreshToken);
  }

  async approveAndExecute(ctx: TenantContext, id: string): Promise<ApprovalDoc> {
    const existing = await this.getById(ctx, id);

    if (existing.status === 'COMPLETED' || existing.status === 'REJECTED' || existing.status === 'EXPIRED') {
      throw new ConflictError(`Approval is already ${existing.status} and cannot be executed`);
    }

    if (new Date(existing.expiresAt).getTime() <= Date.now()) {
      if (existing.status === 'PENDING') {
        await this.approvals.transition(ctx.orgId, id, 'PENDING', 'EXPIRED', ctx.actorUid).catch(() => {});
      }
      throw new ConflictError('Approval request has expired');
    }

    await this.revalidateApprover(ctx, existing);
    this.verifyPayloadIntegrity(ctx, existing);

    const executionLeaseId = randomUUID();

    if (existing.status === 'PENDING') {
      await this.approvals.transition(ctx.orgId, id, 'PENDING', 'APPROVED', ctx.actorUid);
      await this.approvals.transition(ctx.orgId, id, 'APPROVED', 'EXECUTING', ctx.actorUid, null, { executionLeaseId });
    } else if (existing.status === 'APPROVED') {
      await this.approvals.transition(ctx.orgId, id, 'APPROVED', 'EXECUTING', ctx.actorUid, null, { executionLeaseId });
    } else if (existing.status === 'FAILED') {
      await this.approvals.transition(ctx.orgId, id, 'FAILED', 'EXECUTING', ctx.actorUid, null, { executionLeaseId });
    } else if (existing.status === 'EXECUTING') {
      await this.approvals.transition(ctx.orgId, id, 'EXECUTING', 'EXECUTING', ctx.actorUid, null, { executionLeaseId });
    }

    try {
      const outcome = await this.executeAction(ctx, existing);
      const completed = await this.approvals.transition(ctx.orgId, id, 'EXECUTING', 'COMPLETED', ctx.actorUid, null, {
        expectedLeaseId: executionLeaseId,
      });
      await this.audit.record(ctx.orgId, {
        actorUid: ctx.actorUid,
        action: 'approval.approve_execute',
        targetType: 'approval',
        targetId: id,
        details: { actionType: existing.actionType, agentName: existing.agentName, ...outcome },
      });
      return completed;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Execution failed';
      await this.approvals
        .transition(ctx.orgId, id, 'EXECUTING', 'FAILED', ctx.actorUid, message, {
          expectedLeaseId: executionLeaseId,
        })
        .catch(() => {});
      await this.audit.record(ctx.orgId, {
        actorUid: ctx.actorUid,
        action: 'approval.execution_failed',
        targetType: 'approval',
        targetId: id,
        details: { error: message },
      });
      throw err;
    }
  }

  async reject(ctx: TenantContext, id: string): Promise<ApprovalDoc> {
    const existing = await this.getById(ctx, id);
    await this.revalidateApprover(ctx, existing);
    const rejected = await this.approvals.transition(ctx.orgId, id, 'PENDING', 'REJECTED', ctx.actorUid);
    await this.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'approval.reject',
      targetType: 'approval',
      targetId: id,
      details: { actionType: rejected.actionType, agentName: rejected.agentName },
    });
    return rejected;
  }

  private async executeAction(
    ctx: TenantContext,
    approval: ApprovalDoc,
  ): Promise<Record<string, unknown>> {
    const p = approval.payload;
    const marker = `[approval:${approval.id}]`;

    switch (approval.actionType) {
      case 'create_meeting':
      case 'create_calendar_event': {
        const startTime = String(p.startTime);
        const endTime = String(p.endTime);
        const existingMtgs = await this.crmService.listMeetings(ctx, { limit: 50 });
        const already = existingMtgs.items.find(
          (m) => (m.description ?? '').includes(marker) && m.startTime === startTime,
        );
        if (already) return { idempotentReplay: true, meetingId: already.id };

        const baseDesc = typeof p.description === 'string' ? p.description : '';
        const attendees = Array.isArray(p.attendees) ? (p.attendees as string[]) : [];
        let googleEventId: string | null = null;
        let meetingLink: string | null = null;

        // Recheck CRM conflict before external or internal creation
        const created = await this.crmService.createMeeting(ctx, {
          title: String(p.title ?? 'CRM Meeting'),
          description: `${baseDesc} ${marker}`.trim(),
          startTime,
          endTime,
          attendees,
          status: 'scheduled',
        });

        if (this.calendar && (await this.isProviderConnected(ctx.orgId, 'google_calendar'))) {
          const gRes = await this.calendar.createApprovedEvent(ctx, {
            summary: String(p.title ?? 'CRM Meeting'),
            description: baseDesc || undefined,
            startTime,
            endTime,
            attendees,
          });
          googleEventId = gRes.eventId;
          meetingLink = gRes.htmlLink;
          await this.crmService.updateMeeting(ctx, created.id, { googleEventId, meetingLink });
        }

        return { meetingId: created.id, googleEventId };
      }

      case 'update_calendar_event': {
        const meetingId = String(p.meetingId);
        const existing = await this.crmService.getMeeting(ctx, meetingId);
        const patch: { title?: string; description?: string; startTime?: string; endTime?: string } = {};
        if (typeof p.title === 'string') patch.title = p.title;
        if (typeof p.description === 'string') patch.description = p.description;
        if (typeof p.startTime === 'string') patch.startTime = p.startTime;
        if (typeof p.endTime === 'string') patch.endTime = p.endTime;

        await this.crmService.updateMeeting(ctx, meetingId, patch);
        if (existing.googleEventId && this.calendar && (await this.isProviderConnected(ctx.orgId, 'google_calendar'))) {
          await this.calendar.updateApprovedEvent(ctx, existing.googleEventId, {
            summary: patch.title,
            description: patch.description,
            startTime: patch.startTime,
            endTime: patch.endTime,
          });
        }
        return { meetingId, googleEventId: existing.googleEventId ?? null };
      }

      case 'cancel_calendar_event': {
        const meetingId = String(p.meetingId);
        const existing = await this.crmService.getMeeting(ctx, meetingId);
        await this.crmService.cancelMeeting(ctx, meetingId);
        if (existing.googleEventId && this.calendar && (await this.isProviderConnected(ctx.orgId, 'google_calendar'))) {
          await this.calendar.cancelApprovedEvent(ctx, existing.googleEventId);
        }
        return { meetingId, cancelled: true };
      }

      case 'send_email':
      case 'send_payment_reminder': {
        const existingEmails = await this.emails.list(ctx.orgId, { limit: 50 });
        const already = existingEmails.items.find((e) => e.bodyText.includes(marker));
        if (already) return { idempotentReplay: true, emailId: already.id };

        const toList = Array.isArray(p.to) && p.to.length > 0 ? (p.to as string[]) : ['pending-recipient@example.com'];
        const subject = String(p.subject ?? 'Synapse Follow-up');
        const bodyText = String(p.bodyText ?? '');
        const gmailConnected = Boolean(this.gmail && (await this.isProviderConnected(ctx.orgId, 'gmail')));

        if (gmailConnected && this.gmail) {
          const sent = await this.gmail.sendApprovedEmail(ctx, { to: toList, subject, bodyText });
          const saved = await this.emails.create(ctx.orgId, ctx.actorUid, {
            customerId: typeof p.customerId === 'string' ? p.customerId : null,
            direction: 'outbound',
            from: 'me@gmail.connected',
            to: toList,
            subject,
            bodyText: `${bodyText}\n\n${marker}`.trim(),
            status: 'sent',
            priority: 'normal',
            aiDrafted: true,
            gmailMessageId: sent.messageId,
            gmailThreadId: sent.threadId,
          });
          return { emailId: saved.id, gmailMessageId: sent.messageId, delivered: true };
        }

        // Gmail not connected: persist as approved draft, never claiming live delivery
        const draft = await this.emails.create(ctx.orgId, ctx.actorUid, {
          customerId: typeof p.customerId === 'string' ? p.customerId : null,
          direction: 'outbound',
          from: 'noreply@synapse-crm.local',
          to: toList,
          subject,
          bodyText: `${bodyText}\n\n${marker}`.trim(),
          status: 'approved',
          priority: 'normal',
          aiDrafted: true,
        });
        return { emailId: draft.id, delivered: false };
      }

      case 'archive_customer': {
        await this.crmService.archiveCustomer(ctx, String(p.customerId));
        return { customerId: String(p.customerId), archived: true };
      }

      default:
        throw new ConflictError(`Unsupported approval actionType: ${approval.actionType}`);
    }
  }
}
