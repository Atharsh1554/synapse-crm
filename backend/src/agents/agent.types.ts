export interface AgentResult {
  agent: string;
  reply: string;
  requiresApproval?: boolean;
  approvalId?: string;
  data?: unknown;
}

export interface CrmAgent {
  name: string;
  handle(prompt: string, context?: Record<string, unknown>): Promise<AgentResult>;
}
