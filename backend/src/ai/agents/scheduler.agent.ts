import { randomUUID } from 'node:crypto';
import type { TenantContext } from '../../auth/tenant.guard.js';
import {
  approvalExpiryIso,
  type SpecializedAgent,
  type SpecializedAgentDeps,
  type SpecializedAgentOutput,
} from './specialized.types.js';

interface MeetingRecord {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  status: string;
}

export class SchedulerSpecializedAgent implements SpecializedAgent {
  readonly name = 'scheduler.agent' as const;

  constructor(private readonly deps: SpecializedAgentDeps) {}

  async run(ctx: TenantContext, prompt: string, runId: string): Promise<SpecializedAgentOutput> {
    const res = (await this.deps.tools.execute(
      ctx,
      'list_meetings',
      { limit: 50 },
      { runId, agentName: this.name, agentLogs: this.deps.agentLogs },
    )) as { items: MeetingRecord[] };

    const activeMeetings = res.items.filter((m) => m.status === 'scheduled' || m.status === 'rescheduled');

    const publicIntegrations = this.deps.integrations
      ? await this.deps.integrations.listPublic(ctx.orgId)
      : [];
    const calConnected = publicIntegrations.some((i) => i.provider === 'google_calendar' && i.status === 'connected');

    const tomorrow = new Date(Date.now() + 86_400_000);
    const yyyyMmDd = tomorrow.toISOString().slice(0, 10);
    const candidateHours = ['10:00:00.000Z', '14:00:00.000Z', '16:00:00.000Z'];
    let externalBusy: { start: string; end: string }[] = [];
    let calendarVerified = false;

    if (calConnected && this.deps.calendar) {
      try {
        externalBusy = await this.deps.calendar.getAvailability(
          ctx,
          `${yyyyMmDd}T00:00:00.000Z`,
          `${yyyyMmDd}T23:59:59.000Z`,
        );
        calendarVerified = true;
      } catch {
        calendarVerified = false;
      }
    }

    const availableSlots: { startTime: string; endTime: string }[] = [];

    for (const h of candidateHours) {
      const startIso = `${yyyyMmDd}T${h}`;
      const startMs = new Date(startIso).getTime();
      const endMs = startMs + 30 * 60_000;
      const endIso = new Date(endMs).toISOString();
      const crmConflict = activeMeetings.some((m) => {
        const ms = new Date(m.startTime).getTime();
        const me = new Date(m.endTime).getTime();
        return ms < endMs && me > startMs;
      });
      const calConflict = externalBusy.some((b) => {
        const bs = new Date(b.start).getTime();
        const be = new Date(b.end).getTime();
        return bs < endMs && be > startMs;
      });
      if (!crmConflict && !calConflict) {
        availableSlots.push({ startTime: startIso, endTime: endIso });
      }
    }

    const proposedApprovals: SpecializedAgentOutput['proposedApprovals'] = [];
    if (/\b(schedule|book|create|set up|arrange)\b/i.test(prompt) && availableSlots.length > 0) {
      const slot = availableSlots[0];
      const approval = await this.deps.approvals.create(ctx.orgId, ctx.actorUid, {
        runId,
        agentName: this.name,
        actionType: 'create_meeting',
        idempotencyKey: `mtg-${runId}-${randomUUID().slice(0, 8)}`,
        payload: {
          title: 'CRM Follow-up Meeting',
          startTime: slot.startTime,
          endTime: slot.endTime,
          description: 'Proposed by Scheduler Agent. Google Calendar sync pending Phase 11.',
        },
        reason: 'Creating calendar meetings requires explicit human approval.',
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
      `Found ${activeMeetings.length} active CRM meeting(s) and ${availableSlots.length} slot(s) for ${yyyyMmDd} ` +
      (calendarVerified
        ? '(verified against Google Calendar FreeBusy).'
        : '(CRM records only — Google Calendar availability is unverified until connected).') +
      (proposedApprovals.length > 0
        ? ` Created ${proposedApprovals.length} PENDING meeting approval request(s).`
        : '');

    return {
      agent: this.name,
      summary,
      retrievedSummary: {
        crmMeetingsCount: activeMeetings.length,
        calendarConnected: calConnected,
        calendarAvailabilityVerified: calendarVerified,
        availableSlots,
      },
      proposedApprovals,
      toolCallsUsed: 1,
    };
  }
}
