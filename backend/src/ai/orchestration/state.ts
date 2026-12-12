import { Annotation } from '@langchain/langgraph';
import type { TenantContext } from '../../auth/tenant.guard.js';
import type { SpecializedAgentName, SpecializedAgentOutput } from '../agents/specialized.types.js';
import type {
  AiMessageInput,
  AiProviderName,
  AiTaskType,
  AiUsageMetrics,
} from '../providers/ai-provider.interface.js';
import type { ManagerPlan } from '../schemas/ai-io.schema.js';

export const SynapseGraphAnnotation = Annotation.Root({
  orgId: Annotation<string>(),
  userId: Annotation<string>(),
  runId: Annotation<string>(),
  tenantContext: Annotation<TenantContext>(),
  conversationId: Annotation<string | null>(),
  prompt: Annotation<string>(),
  history: Annotation<AiMessageInput[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  taskType: Annotation<AiTaskType>({
    reducer: (_prev, next) => next,
    default: () => 'general_chat',
  }),
  preparedMessages: Annotation<AiMessageInput[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  plan: Annotation<ManagerPlan | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  selectedAgents: Annotation<SpecializedAgentName[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  agentResults: Annotation<SpecializedAgentOutput[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  stepCount: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 0,
  }),
  maxSteps: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 4,
  }),
  toolCallsUsed: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 0,
  }),
  maxToolCalls: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 10,
  }),
  provider: Annotation<AiProviderName | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  model: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  usage: Annotation<AiUsageMetrics | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  estimatedCostUsd: Annotation<number | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  latencyMs: Annotation<number>({
    reducer: (_prev, next) => next,
    default: () => 0,
  }),
  error: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
});

export type SynapseGraphState = typeof SynapseGraphAnnotation.State;
