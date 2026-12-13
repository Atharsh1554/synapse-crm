import type { TenantContext } from '../../auth/tenant.guard.js';
import { ForbiddenError, NotFoundError } from '../../common/errors.js';
import type { AiIdempotencyRepository } from '../../firebase/firestore.ai-idempotency.repository.js';
import type { AgentLogRepository, AiConversationRepository } from '../../repositories/crm.repositories.js';
import type { PaginationQuery } from '../../schemas/common.schema.js';
import type { SpecializedAgent, SpecializedAgentName } from '../agents/specialized.types.js';
import { buildManagerGraph } from '../orchestration/graph.js';
import { AiServiceUnavailableError, type ModelRouter } from '../router/model-router.js';
import type { ProviderRegistry } from '../router/provider-registry.js';
import { redactSensitiveText } from '../schemas/ai-io.schema.js';
import { AiQuotaExceededError, type AiUsageService } from '../usage/usage.service.js';

export interface AiServiceDeps {
  conversations: AiConversationRepository;
  agentLogs: AgentLogRepository;
  usage: AiUsageService;
  router: ModelRouter;
  registry: ProviderRegistry;
  idempotency?: AiIdempotencyRepository;
  specializedAgents?: Partial<Record<SpecializedAgentName, SpecializedAgent>>;
}

export class AiService {
  private readonly graph: ReturnType<typeof buildManagerGraph>;

  constructor(private readonly deps: AiServiceDeps) {
    this.graph = buildManagerGraph(deps.router, deps.specializedAgents ?? {});
  }

  getStatus() {
    return {
      configuredProviders: this.deps.registry.listConfigured(),
      ready: this.deps.registry.hasAnyConfigured(),
    };
  }

  listConversations(ctx: TenantContext, query?: PaginationQuery) {
    return this.deps.conversations.listConversations(ctx.orgId, ctx.actorUid, query);
  }

  async getConversationWithMessages(ctx: TenantContext, conversationId: string, query?: PaginationQuery) {
    const conv = await this.deps.conversations.getConversation(ctx.orgId, conversationId);
    if (!conv) throw new NotFoundError('Conversation not found');
    if (conv.userId !== ctx.actorUid && ctx.role !== 'owner' && ctx.role !== 'admin') {
      throw new ForbiddenError('You do not have access to this conversation');
    }
    const messages = await this.deps.conversations.listMessages(ctx.orgId, conversationId, query);
    return { conversation: conv, messages };
  }

  getUsageSummary(ctx: TenantContext) {
    return this.deps.usage.getSummary(ctx.orgId, ctx.actorUid);
  }

  async chat(
    ctx: TenantContext,
    input: { prompt: string; conversationId?: string; idempotencyKey?: string },
  ) {
    if (!this.deps.registry.hasAnyConfigured()) {
      throw new AiServiceUnavailableError(
        'AI providers are not configured. Set GEMINI_API_KEY or OPENAI_API_KEY on the backend.',
      );
    }

    const idemKey = input.idempotencyKey;
    if (idemKey && this.deps.idempotency) {
      const acquired = await this.deps.idempotency.acquire(ctx.orgId, ctx.actorUid, idemKey);
      if (acquired.state === 'completed') {
        return acquired.response;
      }
    }

    try {
      const response = await this.executeChat(ctx, input);
      if (idemKey && this.deps.idempotency) {
        await this.deps.idempotency.complete(ctx.orgId, ctx.actorUid, idemKey, response);
      }
      return response;
    } catch (err) {
      if (idemKey && this.deps.idempotency) {
        const msg = err instanceof Error ? redactSensitiveText(err.message) : 'Chat execution failed';
        await this.deps.idempotency.fail(ctx.orgId, ctx.actorUid, idemKey, msg).catch(() => {});
      }
      throw err;
    }
  }

  private async executeChat(
    ctx: TenantContext,
    input: { prompt: string; conversationId?: string },
  ) {
    await this.deps.usage.checkLimits(ctx.orgId, ctx.actorUid);

    let convId = input.conversationId;
    if (convId) {
      const existing = await this.deps.conversations.getConversation(ctx.orgId, convId);
      if (!existing) throw new NotFoundError('Conversation not found');
      if (existing.userId !== ctx.actorUid) {
        throw new ForbiddenError('You cannot post to another user conversation');
      }
    } else {
      const title = input.prompt.slice(0, 60);
      const created = await this.deps.conversations.createConversation(ctx.orgId, ctx.actorUid, {
        userId: ctx.actorUid,
        title,
      });
      convId = created.id;
    }

    const prevMessages = await this.deps.conversations.listMessages(ctx.orgId, convId, { limit: 12 });
    const history = prevMessages.items.map((m) => ({ role: m.role, content: m.content }));

    const userMsg = await this.deps.conversations.addMessage(ctx.orgId, convId, ctx.actorUid, {
      role: 'user',
      content: input.prompt,
    });

    const run = await this.deps.agentLogs.createRun(ctx.orgId, ctx.actorUid, {
      conversationId: convId,
      userId: ctx.actorUid,
      userPrompt: redactSensitiveText(input.prompt),
      status: 'running',
      totalTokens: 0,
      estimatedCostUsd: 0,
    });

    const result = await this.graph.invoke({
      orgId: ctx.orgId,
      userId: ctx.actorUid,
      runId: run.id,
      tenantContext: ctx,
      conversationId: convId,
      prompt: input.prompt,
      history,
    });

    if (result.error || !result.plan) {
      await this.deps.agentLogs.updateRunStatus(ctx.orgId, run.id, 'failed', result.error ?? 'Unknown error');
      if (result.provider) {
        await this.deps.usage.recordUsage({
          orgId: ctx.orgId,
          userId: ctx.actorUid,
          conversationId: convId,
          provider: result.provider,
          model: result.model ?? 'unknown',
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          estimatedCostUsd: null,
          latencyMs: result.latencyMs,
          status: 'failed',
        });
      }
      if (result.error && /rate limit|quota exceeded/i.test(result.error)) {
        throw new AiQuotaExceededError(result.error);
      }
      throw new AiServiceUnavailableError(result.error ?? 'AI provider failed to generate a valid response');
    }

    const proposedApprovals = result.agentResults.flatMap((r) => r.proposedApprovals);
    const runStatus = proposedApprovals.length > 0 ? 'awaiting_approval' : 'completed';

    const assistantMsg = await this.deps.conversations.addMessage(ctx.orgId, convId, ctx.actorUid, {
      role: 'assistant',
      content: result.plan.reply,
      agentName: result.selectedAgents[0] ?? result.plan.targetAgent,
      runId: run.id,
    });

    await this.deps.agentLogs.updateRunStatus(ctx.orgId, run.id, runStatus);

    if (result.provider && result.model) {
      await this.deps.usage.recordUsage({
        orgId: ctx.orgId,
        userId: ctx.actorUid,
        conversationId: convId,
        provider: result.provider,
        model: result.model,
        inputTokens: result.usage?.inputTokens ?? null,
        outputTokens: result.usage?.outputTokens ?? null,
        totalTokens: result.usage?.totalTokens ?? null,
        estimatedCostUsd: result.estimatedCostUsd ?? null,
        latencyMs: result.latencyMs,
        status: 'completed',
      });
    }

    return {
      conversationId: convId,
      runId: run.id,
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      plan: result.plan,
      delegatedAgents: result.selectedAgents,
      agentResults: result.agentResults,
      proposedApprovals,
      metadata: {
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        estimatedCostUsd: result.estimatedCostUsd,
        latencyMs: result.latencyMs,
      },
    };
  }
}
