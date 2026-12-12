import { z } from 'zod';
import { docIdSchema, isoDateTimeSchema, type TenantScopedDoc } from './common.schema.js';

// Integrations (OAuth tokens & secrets are server-only; never returned to clients)
export const INTEGRATION_PROVIDERS = ['gmail', 'google_calendar'] as const;
export const INTEGRATION_STATUSES = ['connected', 'disconnected', 'revoked', 'error'] as const;

export const upsertIntegrationSchema = z
  .object({
    provider: z.enum(INTEGRATION_PROVIDERS),
    accountEmail: z.string().trim().email().max(254),
    scopes: z.array(z.string().trim().min(1)).max(30),
    status: z.enum(INTEGRATION_STATUSES).default('connected'),
    encryptedRefreshToken: z.string().min(1).max(4096).optional(),
    tokenExpiresAt: isoDateTimeSchema.nullable().optional(),
    syncCursor: z.string().max(500).nullable().optional(),
    lastSyncedAt: isoDateTimeSchema.nullable().optional(),
    lastError: z.string().max(1000).nullable().optional(),
  })
  .strict();
export type UpsertIntegrationInput = z.infer<typeof upsertIntegrationSchema>;

export interface IntegrationDoc extends TenantScopedDoc {
  provider: (typeof INTEGRATION_PROVIDERS)[number];
  accountEmail: string;
  scopes: string[];
  status: (typeof INTEGRATION_STATUSES)[number];
  encryptedRefreshToken?: string;
  tokenExpiresAt: string | null;
  syncCursor?: string | null;
  lastSyncedAt?: string | null;
  lastError?: string | null;
}

export type IntegrationPublicView = Omit<IntegrationDoc, 'encryptedRefreshToken'>;

// AI Conversations & Messages subcollection
export const createAiConversationSchema = z
  .object({
    userId: docIdSchema,
    title: z.string().trim().min(1).max(200).default('New conversation'),
  })
  .strict();
export type CreateAiConversationInput = z.infer<typeof createAiConversationSchema>;
export interface AiConversationDoc extends TenantScopedDoc, CreateAiConversationInput {
  messageCount: number;
  lastMessageAt: string | null;
}

export const AI_MESSAGE_ROLES = ['user', 'assistant', 'system'] as const;
export const createAiMessageSchema = z
  .object({
    role: z.enum(AI_MESSAGE_ROLES),
    content: z.string().min(1).max(50_000),
    agentName: z.string().trim().max(100).nullable().optional(),
    runId: docIdSchema.nullable().optional(),
  })
  .strict();
export type CreateAiMessageInput = z.infer<typeof createAiMessageSchema>;
export interface AiMessageDoc extends TenantScopedDoc, CreateAiMessageInput {
  conversationId: string;
}

// Agent Runs & Actions
export const AGENT_RUN_STATUSES = ['running', 'completed', 'awaiting_approval', 'failed'] as const;
export const createAgentRunSchema = z
  .object({
    conversationId: docIdSchema.nullable().optional(),
    userId: docIdSchema,
    managerPlan: z.string().max(4000).nullable().optional(),
    userPrompt: z.string().min(1).max(20_000),
    modelUsed: z.string().trim().max(100).optional(),
    status: z.enum(AGENT_RUN_STATUSES).default('running'),
    totalTokens: z.number().int().min(0).default(0),
    estimatedCostUsd: z.number().min(0).default(0),
    errorMessage: z.string().max(2000).nullable().optional(),
  })
  .strict();
export type CreateAgentRunInput = z.infer<typeof createAgentRunSchema>;
export type AgentRunDoc = TenantScopedDoc & CreateAgentRunInput;

export const AGENT_ACTION_STATUSES = ['planned', 'pending_approval', 'executed', 'failed', 'skipped'] as const;
export const createAgentActionSchema = z
  .object({
    runId: docIdSchema,
    agentName: z.string().trim().min(1).max(100),
    toolName: z.string().trim().min(1).max(100),
    inputSummary: z.record(z.string(), z.unknown()).default({}),
    outputSummary: z.record(z.string(), z.unknown()).nullable().optional(),
    status: z.enum(AGENT_ACTION_STATUSES).default('planned'),
  })
  .strict();
export type CreateAgentActionInput = z.infer<typeof createAgentActionSchema>;
export type AgentActionDoc = TenantScopedDoc & CreateAgentActionInput;

// Approvals (PENDING -> APPROVED -> EXECUTING -> COMPLETED | FAILED, or PENDING -> REJECTED | EXPIRED)
export const APPROVAL_STATUSES = [
  'PENDING',
  'APPROVED',
  'EXECUTING',
  'COMPLETED',
  'REJECTED',
  'EXPIRED',
  'FAILED',
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const createApprovalSchema = z
  .object({
    runId: docIdSchema.nullable().optional(),
    agentName: z.string().trim().min(1).max(100),
    actionType: z.string().trim().min(1).max(100),
    idempotencyKey: z.string().trim().min(8).max(128),
    payload: z.record(z.string(), z.unknown()),
    reason: z.string().trim().min(1).max(1000),
    expiresAt: isoDateTimeSchema,
  })
  .strict();
export type CreateApprovalInput = z.infer<typeof createApprovalSchema>;
export interface ApprovalDoc extends TenantScopedDoc, CreateApprovalInput {
  payloadHash?: string;
  status: ApprovalStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  executionStartedAtMs?: number | null;
  executedAt: string | null;
  executionError: string | null;
}

// Audit Logs
export interface AuditLogDoc {
  id: string;
  orgId: string;
  actorUid: string;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

// Automation Rules (management only; no unrestricted background auto-execution)
export const AUTOMATION_TRIGGER_TYPES = [
  'invoice_overdue',
  'lead_inactive',
  'meeting_upcoming',
  'email_received',
  'manual',
] as const;

export const AUTOMATION_ACTION_TYPES = [
  'draft_payment_reminder',
  'draft_follow_up_email',
  'create_task',
  'propose_meeting',
  'notify_manager',
] as const;

const CONSEQUENT_ACTIONS = new Set<string>([
  'draft_payment_reminder',
  'draft_follow_up_email',
  'propose_meeting',
]);

export const createAutomationRuleSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000).default(''),
    triggerType: z.enum(AUTOMATION_TRIGGER_TYPES),
    triggerConfig: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
    actionType: z.enum(AUTOMATION_ACTION_TYPES),
    actionConfig: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
    enabled: z.boolean().default(false),
    requiresApproval: z.boolean().default(true),
  })
  .strict()
  .refine(
    (v) => !CONSEQUENT_ACTIONS.has(v.actionType) || v.requiresApproval === true,
    { message: 'Consequential actions must have requiresApproval set to true' },
  );

export const updateAutomationRuleSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(1000).optional(),
    triggerType: z.enum(AUTOMATION_TRIGGER_TYPES).optional(),
    triggerConfig: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    actionType: z.enum(AUTOMATION_ACTION_TYPES).optional(),
    actionConfig: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    enabled: z.boolean().optional(),
    requiresApproval: z.boolean().optional(),
  })
  .strict()
  .refine(
    (v) => !v.actionType || !CONSEQUENT_ACTIONS.has(v.actionType) || v.requiresApproval !== false,
    { message: 'Consequential actions must require approval' },
  );

export type CreateAutomationRuleInput = z.infer<typeof createAutomationRuleSchema>;
export type UpdateAutomationRuleInput = z.infer<typeof updateAutomationRuleSchema>;
export type AutomationRuleDoc = TenantScopedDoc & CreateAutomationRuleInput;
