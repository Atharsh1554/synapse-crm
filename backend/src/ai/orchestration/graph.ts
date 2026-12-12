import { END, START, StateGraph } from '@langchain/langgraph';
import type { SpecializedAgent, SpecializedAgentName, SpecializedAgentOutput } from '../agents/specialized.types.js';
import { MANAGER_SYSTEM_PROMPT, wrapUntrustedInput } from '../prompts/system.prompts.js';
import type { AiTaskType } from '../providers/ai-provider.interface.js';
import type { ModelRouter } from '../router/model-router.js';
import { ManagerPlanSchema, redactSensitiveText } from '../schemas/ai-io.schema.js';
import { SynapseGraphAnnotation, type SynapseGraphState } from './state.js';

export function classifyTaskType(prompt: string): AiTaskType {
  const p = prompt.toLowerCase();
  if (p.includes('email') || p.includes('inbox') || p.includes('reply')) return 'email_summarization';
  if (p.includes('invoice') || p.includes('overdue') || p.includes('payment')) return 'invoice_analysis';
  if (p.includes('report') || p.includes('revenue') || p.includes('analytics') || p.includes('trend')) {
    return 'business_intelligence';
  }
  if (p.includes('customer') || p.includes('lead') || p.includes('summary') || p.includes('summarize')) {
    return 'crm_summarization';
  }
  if (p.includes('plan') || p.includes('strategy') || p.includes('workflow')) return 'complex_planning';
  return 'general_chat';
}

export function selectAgentsForRequest(
  prompt: string,
  plannedTarget: string,
  maxAgents = 2,
): SpecializedAgentName[] {
  const p = prompt.toLowerCase();
  const agents = new Set<SpecializedAgentName>();

  if (plannedTarget !== 'manager.agent') {
    agents.add(plannedTarget as SpecializedAgentName);
  }
  if (/\b(email|inbox|reply|draft)\b/.test(p)) agents.add('email.agent');
  if (/\b(invoice|overdue|payment|billing|reminder)\b/.test(p)) agents.add('invoice.agent');
  if (/\b(meeting|schedule|calendar|slot|appointment)\b/.test(p)) agents.add('scheduler.agent');
  if (/\b(report|revenue|analytics|bi|metrics|business|trend|pipeline)\b/.test(p)) agents.add('bi.agent');

  return [...agents].slice(0, maxAgents);
}

export function buildManagerGraph(
  router: ModelRouter,
  specializedAgents: Partial<Record<SpecializedAgentName, SpecializedAgent>> = {},
) {
  const classifyIntent = async (state: SynapseGraphState): Promise<Partial<SynapseGraphState>> => {
    return {
      taskType: classifyTaskType(state.prompt),
      stepCount: state.stepCount + 1,
    };
  };

  const prepareContext = async (state: SynapseGraphState): Promise<Partial<SynapseGraphState>> => {
    const safeHistory = state.history.slice(-10).map((m) => ({
      role: m.role,
      content: m.role === 'user' ? wrapUntrustedInput('untrusted_user_input', m.content) : m.content,
    }));

    return {
      preparedMessages: [
        { role: 'system', content: MANAGER_SYSTEM_PROMPT },
        ...safeHistory,
        { role: 'user', content: wrapUntrustedInput('untrusted_user_input', state.prompt) },
      ],
      stepCount: state.stepCount + 1,
    };
  };

  const generatePlan = async (state: SynapseGraphState): Promise<Partial<SynapseGraphState>> => {
    if (state.stepCount >= state.maxSteps) {
      return { error: 'Agent execution step limit exceeded', plan: null };
    }
    try {
      const res = await router.generateStructured({
        taskType: state.taskType,
        messages: state.preparedMessages,
        schema: ManagerPlanSchema,
      });

      const selectedAgents = selectAgentsForRequest(state.prompt, res.parsed.targetAgent, 2);

      return {
        plan: res.parsed,
        selectedAgents,
        provider: res.provider,
        model: res.model,
        usage: res.usage,
        estimatedCostUsd: res.estimatedCostUsd,
        latencyMs: res.latencyMs,
        stepCount: state.stepCount + 1,
        error: null,
      };
    } catch (err) {
      const msg = err instanceof Error ? redactSensitiveText(err.message) : 'AI execution failed';
      return { error: msg, plan: null };
    }
  };

  const delegateToAgents = async (state: SynapseGraphState): Promise<Partial<SynapseGraphState>> => {
    if (state.error || !state.plan || state.selectedAgents.length === 0) {
      return {};
    }

    const results: SpecializedAgentOutput[] = [];
    let toolCallsUsed = state.toolCallsUsed;

    for (const agentName of state.selectedAgents) {
      if (toolCallsUsed >= state.maxToolCalls) break;
      const agent = specializedAgents[agentName];
      if (!agent) continue;

      try {
        const out = await agent.run(state.tenantContext, state.prompt, state.runId);
        results.push(out);
        toolCallsUsed += out.toolCallsUsed;
      } catch (err) {
        const msg = err instanceof Error ? redactSensitiveText(err.message) : 'Agent execution failed';
        results.push({
          agent: agentName,
          summary: `Agent encountered an error: ${msg}`,
          retrievedSummary: { error: msg },
          proposedApprovals: [],
          toolCallsUsed: 0,
        });
      }
    }

    const synthesizedReply =
      results.length > 0
        ? `${state.plan.reply}\n\n${results.map((r) => `[${r.agent}] ${r.summary}`).join('\n')}`
        : state.plan.reply;

    return {
      agentResults: results,
      toolCallsUsed,
      stepCount: state.stepCount + 1,
      plan: {
        ...state.plan,
        reply: synthesizedReply,
      },
    };
  };

  return new StateGraph(SynapseGraphAnnotation)
    .addNode('classifyIntent', classifyIntent)
    .addNode('prepareContext', prepareContext)
    .addNode('generatePlan', generatePlan)
    .addNode('delegateToAgents', delegateToAgents)
    .addEdge(START, 'classifyIntent')
    .addEdge('classifyIntent', 'prepareContext')
    .addEdge('prepareContext', 'generatePlan')
    .addEdge('generatePlan', 'delegateToAgents')
    .addEdge('delegateToAgents', END)
    .compile();
}
