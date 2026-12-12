import type { z } from 'zod';

export type AiProviderName = 'gemini' | 'openai';

export type AiTaskType =
  | 'general_chat'
  | 'crm_summarization'
  | 'email_summarization'
  | 'invoice_analysis'
  | 'business_intelligence'
  | 'complex_planning';

export interface ProviderCapabilities {
  structuredOutput: boolean;
  streaming: boolean;
}

export interface AiMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiGenerateRequest {
  model: string;
  messages: AiMessageInput[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface AiStructuredRequest<T> extends AiGenerateRequest {
  schema: z.ZodType<T>;
  schemaName?: string;
}

export interface AiUsageMetrics {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface AiNormalizedResponse {
  provider: AiProviderName;
  model: string;
  content: string;
  usage: AiUsageMetrics;
  latencyMs: number;
  finishReason: string | null;
}

export interface AiStreamChunk {
  delta: string;
  done: boolean;
}

export class ProviderError extends Error {
  constructor(
    public readonly provider: AiProviderName,
    message: string,
    public readonly options: {
      retryable: boolean;
      statusCode?: number;
      code?: string;
    },
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface AiProvider {
  readonly name: AiProviderName;
  readonly capabilities: ProviderCapabilities;
  isConfigured(): boolean;
  generateText(req: AiGenerateRequest): Promise<AiNormalizedResponse>;
  generateStructured<T>(req: AiStructuredRequest<T>): Promise<AiNormalizedResponse & { parsed: T }>;
  streamText?(req: AiGenerateRequest): AsyncIterable<AiStreamChunk>;
}
