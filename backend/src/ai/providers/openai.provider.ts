import OpenAI from 'openai';
import {
  ProviderError,
  type AiGenerateRequest,
  type AiNormalizedResponse,
  type AiProvider,
  type AiStreamChunk,
  type AiStructuredRequest,
} from './ai-provider.interface.js';

function mapOpenAiError(err: unknown): ProviderError {
  const status = (err as { status?: number }).status;
  const msg = err instanceof Error ? err.message : 'OpenAI request failed';
  const retryable = status === 429 || (status !== undefined && status >= 500) || /timeout|aborted|ECONNRESET/i.test(msg);
  return new ProviderError('openai', msg, { retryable, statusCode: status });
}

export class OpenAiProvider implements AiProvider {
  readonly name = 'openai' as const;
  readonly capabilities = { structuredOutput: true, streaming: true };
  private readonly client: OpenAI | null;

  constructor(private readonly apiKey: string = process.env.OPENAI_API_KEY ?? '') {
    this.client = apiKey.trim().length > 0 ? new OpenAI({ apiKey }) : null;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  async generateText(req: AiGenerateRequest): Promise<AiNormalizedResponse> {
    if (!this.client) {
      throw new ProviderError('openai', 'OpenAI API key is not configured', { retryable: false });
    }
    const started = Date.now();
    try {
      const completion = await this.client.chat.completions.create(
        {
          model: req.model,
          messages: req.messages,
          max_tokens: req.maxTokens,
          temperature: req.temperature,
        },
        { signal: req.signal },
      );

      const choice = completion.choices[0];
      const inputTokens = completion.usage?.prompt_tokens ?? null;
      const outputTokens = completion.usage?.completion_tokens ?? null;
      const totalTokens = completion.usage?.total_tokens ?? null;

      return {
        provider: 'openai',
        model: req.model,
        content: choice?.message?.content ?? '',
        usage: { inputTokens, outputTokens, totalTokens },
        latencyMs: Date.now() - started,
        finishReason: choice?.finish_reason ?? null,
      };
    } catch (err) {
      throw mapOpenAiError(err);
    }
  }

  async generateStructured<T>(req: AiStructuredRequest<T>): Promise<AiNormalizedResponse & { parsed: T }> {
    if (!this.client) {
      throw new ProviderError('openai', 'OpenAI API key is not configured', { retryable: false });
    }
    const started = Date.now();
    try {
      const completion = await this.client.chat.completions.create(
        {
          model: req.model,
          messages: req.messages,
          max_tokens: req.maxTokens,
          temperature: req.temperature ?? 0.2,
          response_format: { type: 'json_object' },
        },
        { signal: req.signal },
      );

      const rawText = completion.choices[0]?.message?.content ?? '';
      let jsonObj: unknown;
      try {
        jsonObj = JSON.parse(rawText);
      } catch {
        throw new ProviderError('openai', 'OpenAI returned invalid JSON for structured output', { retryable: false });
      }
      const parsed = req.schema.safeParse(jsonObj);
      if (!parsed.success) {
        throw new ProviderError('openai', 'OpenAI structured output failed schema validation', { retryable: false });
      }

      const inputTokens = completion.usage?.prompt_tokens ?? null;
      const outputTokens = completion.usage?.completion_tokens ?? null;
      const totalTokens = completion.usage?.total_tokens ?? null;

      return {
        provider: 'openai',
        model: req.model,
        content: rawText,
        parsed: parsed.data,
        usage: { inputTokens, outputTokens, totalTokens },
        latencyMs: Date.now() - started,
        finishReason: completion.choices[0]?.finish_reason ?? null,
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      throw mapOpenAiError(err);
    }
  }

  async *streamText(req: AiGenerateRequest): AsyncIterable<AiStreamChunk> {
    if (!this.client) {
      throw new ProviderError('openai', 'OpenAI API key is not configured', { retryable: false });
    }
    try {
      const stream = await this.client.chat.completions.create(
        {
          model: req.model,
          messages: req.messages,
          max_tokens: req.maxTokens,
          temperature: req.temperature,
          stream: true,
        },
        { signal: req.signal },
      );
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content ?? '';
        if (delta) yield { delta, done: false };
      }
      yield { delta: '', done: true };
    } catch (err) {
      throw mapOpenAiError(err);
    }
  }
}
