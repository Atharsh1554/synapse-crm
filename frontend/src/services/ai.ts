import { api } from './api';

export interface ProposedApproval {
  id: string;
  actionType: string;
  status: string;
  reason: string;
  expiresAt?: string;
}

export interface AgentResultSummary {
  agent: string;
  summary: string;
  retrievedSummary: Record<string, unknown>;
  proposedApprovals: ProposedApproval[];
  toolCallsUsed: number;
}

export interface ChatMessageItem {
  id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  agentName?: string | null;
  provider?: string | null;
  model?: string | null;
  delegatedAgents?: string[];
  planSteps?: string[];
  agentResults?: AgentResultSummary[];
  proposedApprovals?: ProposedApproval[];
  createdAt?: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  messageCount?: number;
  lastMessageAt?: string | null;
}

export interface AiStatusResponse {
  configuredProviders: string[];
  ready: boolean;
}

export interface AiUsageSummary {
  date: string;
  orgTokens: number;
  userTokens: number;
  orgCostUsd: number;
  requestCount: number;
}

export interface AiChatResponse {
  conversationId: string;
  runId: string;
  userMessage: ChatMessageItem;
  assistantMessage: ChatMessageItem;
  plan?: {
    intent?: string;
    targetAgent?: string;
    planSteps?: string[];
    reply: string;
  };
  delegatedAgents?: string[];
  agentResults?: AgentResultSummary[];
  proposedApprovals?: ProposedApproval[];
  metadata: {
    provider?: string | null;
    model?: string | null;
    usage?: {
      inputTokens: number | null;
      outputTokens: number | null;
      totalTokens: number | null;
    } | null;
    estimatedCostUsd?: number | null;
    latencyMs?: number;
  };
}

export const aiApi = {
  async getStatus(): Promise<AiStatusResponse> {
    const res = await api.get<{ data: AiStatusResponse }>('/ai/status');
    return res.data.data;
  },

  async getUsage(): Promise<AiUsageSummary> {
    const res = await api.get<{ data: AiUsageSummary }>('/ai/usage');
    return res.data.data;
  },

  async listConversations(params?: { limit?: number; cursor?: string }) {
    const res = await api.get<{ data: { items: ConversationSummary[]; nextCursor: string | null } }>(
      '/ai/conversations',
      { params },
    );
    return res.data.data;
  },

  async getConversation(id: string, params?: { limit?: number; cursor?: string }) {
    const res = await api.get<{
      data: {
        conversation: ConversationSummary;
        messages: { items: ChatMessageItem[]; nextCursor: string | null };
      };
    }>(`/ai/conversations/${id}`, { params });
    return res.data.data;
  },

  async sendMessage(params: {
    prompt: string;
    conversationId?: string | null;
    idempotencyKey: string;
  }): Promise<AiChatResponse> {
    const path = params.conversationId
      ? `/ai/conversations/${params.conversationId}/messages`
      : '/ai/chat';
    const res = await api.post<{ data: AiChatResponse }>(path, {
      prompt: params.prompt,
      idempotencyKey: params.idempotencyKey,
    });
    return res.data.data;
  },
};
