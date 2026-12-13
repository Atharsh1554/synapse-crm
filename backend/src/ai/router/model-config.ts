import type { AiProviderName, AiTaskType } from '../providers/ai-provider.interface.js';

export interface ModelSpec {
  provider: AiProviderName;
  model: string;
  /** USD per 1M input/output tokens; null when pricing is unconfigured. */
  inputPricePer1MUsd: number | null;
  outputPricePer1MUsd: number | null;
}

export interface TaskRouteSpec {
  primary: { provider: AiProviderName; model: string };
  fallback: { provider: AiProviderName; model: string } | null;
}

const rawGeminiEnv = process.env.AI_PRIMARY_GEMINI_MODEL?.trim();
const geminiDefault = !rawGeminiEnv || rawGeminiEnv === 'gemini-2.5-flash' ? 'gemini-3.5-flash-lite' : rawGeminiEnv;
const geminiBiFallback = process.env.FREE_TIER_MODE === 'true' ? geminiDefault : 'gemini-2.5-pro';
const openaiDefault = process.env.AI_PRIMARY_OPENAI_MODEL || 'gpt-4o-mini';

export const MODEL_CATALOG: Record<string, ModelSpec> = {
  'gemini-3.5-flash-lite': {
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    inputPricePer1MUsd: 0.0,
    outputPricePer1MUsd: 0.0,
  },
  'gemini-2.5-flash': {
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    inputPricePer1MUsd: 0.15,
    outputPricePer1MUsd: 0.6,
  },
  'gemini-2.5-pro': {
    provider: 'gemini',
    model: 'gemini-2.5-pro',
    inputPricePer1MUsd: 1.25,
    outputPricePer1MUsd: 5.0,
  },
  'gpt-4o-mini': {
    provider: 'openai',
    model: 'gpt-4o-mini',
    inputPricePer1MUsd: 0.15,
    outputPricePer1MUsd: 0.6,
  },
  'gpt-4o': {
    provider: 'openai',
    model: 'gpt-4o',
    inputPricePer1MUsd: 2.5,
    outputPricePer1MUsd: 10.0,
  },
};

export const DEFAULT_TASK_ROUTING: Record<AiTaskType, TaskRouteSpec> = {
  general_chat: {
    primary: { provider: 'gemini', model: geminiDefault },
    fallback: { provider: 'openai', model: openaiDefault },
  },
  crm_summarization: {
    primary: { provider: 'gemini', model: geminiDefault },
    fallback: { provider: 'openai', model: openaiDefault },
  },
  email_summarization: {
    primary: { provider: 'gemini', model: geminiDefault },
    fallback: { provider: 'openai', model: openaiDefault },
  },
  invoice_analysis: {
    primary: { provider: 'openai', model: openaiDefault },
    fallback: { provider: 'gemini', model: geminiDefault },
  },
  business_intelligence: {
    primary: { provider: 'openai', model: 'gpt-4o' },
    fallback: { provider: 'gemini', model: geminiBiFallback },
  },
  complex_planning: {
    primary: { provider: 'openai', model: openaiDefault },
    fallback: { provider: 'gemini', model: geminiDefault },
  },
};

export const AI_LIMITS = {
  requestTimeoutMs: Number(process.env.AI_REQUEST_TIMEOUT_MS) || 20_000,
  maxTokensPerRequest: Number(process.env.AI_MAX_TOKENS_PER_REQUEST) || 2048,
  dailyOrgTokenLimit: Number(process.env.AI_DAILY_ORG_TOKEN_LIMIT) || 250_000,
  dailyUserTokenLimit: Number(process.env.AI_DAILY_USER_TOKEN_LIMIT) || 50_000,
  dailyOrgRequestLimit: Number(process.env.AI_DAILY_ORG_REQUEST_LIMIT) || 200,
  dailyOrgCostLimitUsd: Number(process.env.AI_DAILY_ORG_COST_LIMIT_USD) || 10,
  maxRetries: 2,
  baseRetryDelayMs: 250,
};

/**
 * Returns estimated cost in USD, or null when token counts or model pricing are unavailable.
 * Never invents token counts or pricing.
 */
export function estimateCostUsd(
  model: string,
  inputTokens: number | null,
  outputTokens: number | null,
): number | null {
  if (inputTokens === null || outputTokens === null) return null;
  const spec = MODEL_CATALOG[model];
  if (!spec || spec.inputPricePer1MUsd === null || spec.outputPricePer1MUsd === null) {
    return null;
  }
  const cost =
    (inputTokens / 1_000_000) * spec.inputPricePer1MUsd +
    (outputTokens / 1_000_000) * spec.outputPricePer1MUsd;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
