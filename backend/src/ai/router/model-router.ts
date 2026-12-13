import type { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { redactSensitiveText } from '../schemas/ai-io.schema.js';
import {
  ProviderError,
  type AiMessageInput,
  type AiNormalizedResponse,
  type AiProvider,
  type AiTaskType,
} from '../providers/ai-provider.interface.js';
import { AI_LIMITS, DEFAULT_TASK_ROUTING, estimateCostUsd, type TaskRouteSpec } from './model-config.js';
import type { ProviderRegistry } from './provider-registry.js';

export class AiServiceUnavailableError extends HttpError {
  constructor(message = 'No AI providers are configured or available') {
    super(503, message, 'ai_unavailable');
  }
}

export interface RouterOptions {
  routing?: Partial<Record<AiTaskType, TaskRouteSpec>>;
  timeoutMs?: number;
  maxRetries?: number;
  baseRetryDelayMs?: number;
  maxTokensPerRequest?: number;
}

export interface RoutedResult<T = unknown> extends AiNormalizedResponse {
  parsed?: T;
  estimatedCostUsd: number | null;
  fallbackUsed: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>,
  providerName: 'gemini' | 'openai',
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await Promise.race([
      fn(controller.signal),
      new Promise<never>((_resolve, reject) => {
        controller.signal.addEventListener('abort', () => {
          reject(new ProviderError(providerName, `Request timed out after ${timeoutMs}ms`, { retryable: true }));
        });
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export class ModelRouter {
  private readonly routing: Record<AiTaskType, TaskRouteSpec>;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly baseRetryDelayMs: number;
  private readonly maxTokensPerRequest: number;

  constructor(
    private readonly registry: ProviderRegistry,
    opts: RouterOptions = {},
  ) {
    this.routing = { ...DEFAULT_TASK_ROUTING, ...(opts.routing ?? {}) };
    this.timeoutMs = opts.timeoutMs ?? AI_LIMITS.requestTimeoutMs;
    this.maxRetries = opts.maxRetries ?? AI_LIMITS.maxRetries;
    this.baseRetryDelayMs = opts.baseRetryDelayMs ?? AI_LIMITS.baseRetryDelayMs;
    this.maxTokensPerRequest = opts.maxTokensPerRequest ?? AI_LIMITS.maxTokensPerRequest;
  }

  getRoute(taskType: AiTaskType): TaskRouteSpec {
    return this.routing[taskType];
  }

  private async executeWithRetry<T>(
    provider: AiProvider,
    model: string,
    call: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        return await withTimeout(this.timeoutMs, call, provider.name);
      } catch (err) {
        lastErr = err;
        const retryable = err instanceof ProviderError ? err.options.retryable : false;
        if (!retryable || attempt === this.maxRetries) throw err;
        await sleep(this.baseRetryDelayMs * Math.pow(2, attempt));
      }
    }
    throw lastErr;
  }

  async generateStructured<T>(params: {
    taskType: AiTaskType;
    messages: AiMessageInput[];
    schema: z.ZodType<T>;
    maxTokens?: number;
  }): Promise<RoutedResult<T> & { parsed: T }> {
    const route = this.getRoute(params.taskType);
    const maxTokens = Math.min(params.maxTokens ?? this.maxTokensPerRequest, this.maxTokensPerRequest);

    const candidates = [route.primary, ...(route.fallback ? [route.fallback] : [])];
    const configured = candidates.filter((c) => {
      const p = this.registry.get(c.provider);
      return p && p.isConfigured() && p.capabilities.structuredOutput;
    });

    if (configured.length === 0) {
      throw new AiServiceUnavailableError(
        'AI service is not configured. Set GEMINI_API_KEY or OPENAI_API_KEY on the backend.',
      );
    }

    let lastError: unknown;
    for (let i = 0; i < configured.length; i++) {
      const target = configured[i];
      const provider = this.registry.get(target.provider)!;
      try {
        const res = await this.executeWithRetry(provider, target.model, (signal) =>
          provider.generateStructured({
            model: target.model,
            messages: params.messages,
            schema: params.schema,
            maxTokens,
            timeoutMs: this.timeoutMs,
            signal,
          }),
        );
        return {
          ...res,
          estimatedCostUsd: estimateCostUsd(res.model, res.usage.inputTokens, res.usage.outputTokens),
          fallbackUsed: i > 0,
        };
      } catch (err) {
        lastError = err;
      }
    }

    if (lastError instanceof ProviderError && lastError.options.statusCode === 429) {
      throw new HttpError(
        429,
        'AI provider rate limit or free-tier quota exceeded. Please wait a moment and try again.',
        'ai_quota_exceeded',
      );
    }

    throw lastError instanceof Error
      ? new AiServiceUnavailableError(`All AI providers failed: ${redactSensitiveText(lastError.message)}`)
      : new AiServiceUnavailableError();
  }
}
