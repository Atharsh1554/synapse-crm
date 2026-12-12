import type { TenantContext } from '../../auth/tenant.guard.js';
import type { GoogleCalendarIntegrationService } from '../../integrations/calendar.service.js';
import type {
  AgentLogRepository,
  ApprovalRepository,
  IntegrationRepository,
} from '../../repositories/crm.repositories.js';
import type { ApprovalDoc } from '../../schemas/ai.schema.js';
import type { CrmToolRegistry } from '../tools/tool-registry.js';

export type SpecializedAgentName = 'email.agent' | 'invoice.agent' | 'scheduler.agent' | 'bi.agent';

export interface SpecializedAgentDeps {
  tools: CrmToolRegistry;
  approvals: ApprovalRepository;
  agentLogs: AgentLogRepository;
  integrations?: IntegrationRepository;
  calendar?: GoogleCalendarIntegrationService;
}

export interface SpecializedAgentOutput {
  agent: SpecializedAgentName;
  summary: string;
  retrievedSummary: Record<string, unknown>;
  proposedApprovals: Pick<ApprovalDoc, 'id' | 'actionType' | 'status' | 'reason' | 'expiresAt'>[];
  toolCallsUsed: number;
}

export interface SpecializedAgent {
  readonly name: SpecializedAgentName;
  run(ctx: TenantContext, prompt: string, runId: string): Promise<SpecializedAgentOutput>;
}

export function approvalExpiryIso(hours = 24): string {
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}
