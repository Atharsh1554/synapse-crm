import { api } from './api';

export interface ApprovalRecord {
  id: string;
  orgId: string;
  runId?: string | null;
  agentName: string;
  actionType: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'EXECUTING' | 'COMPLETED' | 'REJECTED' | 'EXPIRED' | 'FAILED';
  createdBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  executedAt: string | null;
  executionError: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentRunRecord {
  id: string;
  orgId: string;
  conversationId?: string | null;
  userId: string;
  userPrompt: string;
  modelUsed?: string;
  status: 'running' | 'completed' | 'awaiting_approval' | 'failed';
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentActionRecord {
  id: string;
  runId: string;
  agentName: string;
  toolName: string;
  inputSummary: Record<string, unknown>;
  outputSummary?: Record<string, unknown> | null;
  status: string;
  createdAt: string;
}

export interface AgentStatusEntry {
  agentName: string;
  label: string;
  status: 'Available' | 'Configured' | 'Running' | 'Waiting for approval' | 'Failed' | 'Integration required';
  recentExecutions: number;
  successfulExecutions: number;
  failedExecutions: number;
  pendingApprovals: number;
  lastExecutionAt: string | null;
  lastError: string | null;
  integrationNote: string | null;
}

export interface AutomationRuleRecord {
  id: string;
  orgId: string;
  name: string;
  description: string;
  triggerType: string;
  actionType: string;
  enabled: boolean;
  requiresApproval: boolean;
  version: number;
  createdAt: string;
}

export const automationApi = {
  approvals: {
    async list(params?: { status?: string; cursor?: string; limit?: number }) {
      const res = await api.get<{ data: { items: ApprovalRecord[]; nextCursor: string | null } }>('/approvals', {
        params,
      });
      return res.data.data;
    },
    async approve(id: string) {
      const res = await api.post<{ data: ApprovalRecord }>(`/approvals/${id}/approve`);
      return res.data.data;
    },
    async reject(id: string) {
      const res = await api.post<{ data: ApprovalRecord }>(`/approvals/${id}/reject`);
      return res.data.data;
    },
  },
  runs: {
    async list(params?: { status?: string; cursor?: string; limit?: number }) {
      const res = await api.get<{ data: { items: AgentRunRecord[]; nextCursor: string | null } }>(
        '/automation/runs',
        { params },
      );
      return res.data.data;
    },
    async getWithActions(id: string) {
      const res = await api.get<{ data: { run: AgentRunRecord; actions: AgentActionRecord[] } }>(
        `/automation/runs/${id}`,
      );
      return res.data.data;
    },
  },
  status: {
    async get() {
      const res = await api.get<{ data: { aiProvidersConfigured: string[]; agents: AgentStatusEntry[] } }>(
        '/automation/status',
      );
      return res.data.data;
    },
  },
  rules: {
    async list(params?: { cursor?: string; limit?: number }) {
      const res = await api.get<{ data: { items: AutomationRuleRecord[]; nextCursor: string | null } }>(
        '/automation/rules',
        { params },
      );
      return res.data.data;
    },
    async create(body: {
      name: string;
      description: string;
      triggerType: string;
      actionType: string;
      enabled: boolean;
      requiresApproval: boolean;
    }) {
      const res = await api.post<{ data: AutomationRuleRecord }>('/automation/rules', body);
      return res.data.data;
    },
    async update(id: string, patch: { enabled?: boolean }) {
      const res = await api.patch<{ data: AutomationRuleRecord }>(`/automation/rules/${id}`, patch);
      return res.data.data;
    },
    async remove(id: string) {
      await api.delete(`/automation/rules/${id}`);
    },
  },
};
