import type { ProviderRegistry } from '../ai/router/provider-registry.js';
import { redactSensitiveText } from '../ai/schemas/ai-io.schema.js';
import type { TenantContext } from '../auth/tenant.guard.js';
import { NotFoundError } from '../common/errors.js';
import type {
  AgentLogRepository,
  ApprovalRepository,
  AuditLogWriter,
  AutomationRuleRepository,
  IntegrationRepository,
} from '../repositories/crm.repositories.js';
import type {
  AgentRunDoc,
  CreateAutomationRuleInput,
  UpdateAutomationRuleInput,
} from '../schemas/ai.schema.js';
import type { PaginationQuery } from '../schemas/common.schema.js';

export type AgentMonitorStatus =
  | 'Available'
  | 'Configured'
  | 'Running'
  | 'Waiting for approval'
  | 'Failed'
  | 'Integration required';

export interface AgentStatusEntry {
  agentName: string;
  label: string;
  status: AgentMonitorStatus;
  recentExecutions: number;
  successfulExecutions: number;
  failedExecutions: number;
  pendingApprovals: number;
  lastExecutionAt: string | null;
  lastError: string | null;
  integrationNote: string | null;
}

export class AutomationService {
  constructor(
    private readonly agentLogs: AgentLogRepository,
    private readonly approvals: ApprovalRepository,
    private readonly rules: AutomationRuleRepository,
    private readonly integrations: IntegrationRepository,
    private readonly audit: AuditLogWriter,
    private readonly providerRegistry?: ProviderRegistry,
  ) {}

  private sanitizeRun(run: AgentRunDoc): AgentRunDoc {
    return {
      ...run,
      userPrompt: redactSensitiveText(run.userPrompt),
      errorMessage: run.errorMessage ? redactSensitiveText(run.errorMessage) : null,
    };
  }

  async listRuns(ctx: TenantContext, query?: PaginationQuery & { status?: AgentRunDoc['status'] }) {
    const page = await this.agentLogs.listRuns(ctx.orgId, query);
    return {
      ...page,
      items: page.items.map((r) => this.sanitizeRun(r)),
    };
  }

  async getRunWithActions(ctx: TenantContext, runId: string) {
    const res = await this.agentLogs.getRunWithActions(ctx.orgId, runId);
    if (!res) throw new NotFoundError('Agent run not found');
    return {
      run: this.sanitizeRun(res.run),
      actions: res.actions,
    };
  }

  async getAgentStatusSummary(ctx: TenantContext): Promise<{
    aiProvidersConfigured: string[];
    agents: AgentStatusEntry[];
  }> {
    const [runsPage, pendingApprovalsPage, publicIntegrations] = await Promise.all([
      this.agentLogs.listRuns(ctx.orgId, { limit: 50 }),
      this.approvals.listByStatus(ctx.orgId, 'PENDING', { limit: 50 }),
      this.integrations.listPublic(ctx.orgId),
    ]);

    const runs = runsPage.items;
    const pending = pendingApprovalsPage.items;
    const gmailConnected = publicIntegrations.some((i) => i.provider === 'gmail' && i.status === 'connected');
    const calendarConnected = publicIntegrations.some(
      (i) => i.provider === 'google_calendar' && i.status === 'connected',
    );
    const aiProvidersConfigured = this.providerRegistry ? this.providerRegistry.listConfigured() : [];
    const hasAi = aiProvidersConfigured.length > 0;

    const specs: { name: string; label: string; integrationRequired: string | null }[] = [
      { name: 'manager.agent', label: 'Manager Agent', integrationRequired: null },
      {
        name: 'email.agent',
        label: 'Email Agent',
        integrationRequired: gmailConnected ? null : 'Gmail OAuth pending Phase 11 (CRM drafts only)',
      },
      { name: 'invoice.agent', label: 'Invoice Agent', integrationRequired: null },
      {
        name: 'scheduler.agent',
        label: 'Scheduler Agent',
        integrationRequired: calendarConnected ? null : 'Google Calendar OAuth pending Phase 11 (CRM schedule only)',
      },
      { name: 'bi.agent', label: 'Business Intelligence Agent', integrationRequired: null },
    ];

    const agents: AgentStatusEntry[] = specs.map((spec) => {
      const agentApprovals = pending.filter((a) => a.agentName === spec.name);
      // Manager owns the top-level run; specialized agents have their own runs or pending approvals
      const isManager = spec.name === 'manager.agent';
      const relevantRuns = isManager ? runs : [];
      const successes = relevantRuns.filter((r) => r.status === 'completed').length;
      const failures = relevantRuns.filter((r) => r.status === 'failed').length;
      const latestRun = relevantRuns[0] ?? null;

      let status: AgentMonitorStatus = hasAi ? 'Available' : 'Configured';
      if (spec.integrationRequired) status = 'Integration required';
      if (agentApprovals.length > 0) status = 'Waiting for approval';
      if (latestRun?.status === 'running') status = 'Running';
      if (latestRun?.status === 'failed') status = 'Failed';

      return {
        agentName: spec.name,
        label: spec.label,
        status,
        recentExecutions: relevantRuns.length,
        successfulExecutions: successes,
        failedExecutions: failures,
        pendingApprovals: agentApprovals.length,
        lastExecutionAt: latestRun?.createdAt ?? null,
        lastError: latestRun?.errorMessage ? redactSensitiveText(latestRun.errorMessage) : null,
        integrationNote: spec.integrationRequired,
      };
    });

    return { aiProvidersConfigured, agents };
  }

  // Automation Rules (management only; no unrestricted background auto-execution)
  listRules(ctx: TenantContext, query?: PaginationQuery) {
    return this.rules.list(ctx.orgId, query);
  }

  async getRule(ctx: TenantContext, id: string) {
    const rule = await this.rules.getById(ctx.orgId, id);
    if (!rule) throw new NotFoundError('Automation rule not found');
    return rule;
  }

  async createRule(ctx: TenantContext, input: CreateAutomationRuleInput) {
    const created = await this.rules.create(ctx.orgId, ctx.actorUid, input);
    await this.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'automation_rule.create',
      targetType: 'automation_rule',
      targetId: created.id,
      details: { name: created.name, actionType: created.actionType, enabled: created.enabled },
    });
    return created;
  }

  async updateRule(ctx: TenantContext, id: string, patch: UpdateAutomationRuleInput, expectedVersion?: number) {
    const updated = await this.rules.update(ctx.orgId, id, patch, expectedVersion);
    await this.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'automation_rule.update',
      targetType: 'automation_rule',
      targetId: id,
      details: { enabled: updated.enabled },
    });
    return updated;
  }

  async deleteRule(ctx: TenantContext, id: string) {
    await this.rules.delete(ctx.orgId, id);
    await this.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'automation_rule.delete',
      targetType: 'automation_rule',
      targetId: id,
    });
  }
}
