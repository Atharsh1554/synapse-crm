import { GoogleGenAI } from '@google/genai';
import {
  ProviderError,
  type AiGenerateRequest,
  type AiNormalizedResponse,
  type AiProvider,
  type AiStreamChunk,
  type AiStructuredRequest,
} from './ai-provider.interface.js';

function mapGeminiError(err: unknown): ProviderError {
  const status = (err as { status?: number }).status;
  const msg = err instanceof Error ? err.message : 'Gemini request failed';
  const retryable = status === 429 || (status !== undefined && status >= 500) || /timeout|aborted|ECONNRESET/i.test(msg);
  return new ProviderError('gemini', msg, { retryable, statusCode: status });
}

export class GeminiProvider implements AiProvider {
  readonly name = 'gemini' as const;
  readonly capabilities = { structuredOutput: true, streaming: true };
  private readonly client: GoogleGenAI | null;

  constructor(private readonly apiKey: string = process.env.GEMINI_API_KEY ?? '') {
    this.client = apiKey.trim().length > 0 ? new GoogleGenAI({ apiKey }) : null;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  private buildContents(req: AiGenerateRequest) {
    const systemText = req.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');

    const contents = req.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    return { systemInstruction: systemText || undefined, contents };
  }

  async generateText(req: AiGenerateRequest): Promise<AiNormalizedResponse> {
    if (!this.client) {
      throw new ProviderError('gemini', 'Gemini API key is not configured', { retryable: false });
    }
    const started = Date.now();
    const { systemInstruction, contents } = this.buildContents(req);
    try {
      const response = await this.client.models.generateContent({
        model: req.model,
        contents,
        config: {
          systemInstruction,
          maxOutputTokens: req.maxTokens,
          temperature: req.temperature,
          abortSignal: req.signal,
        },
      });
      const inputTokens = response.usageMetadata?.promptTokenCount ?? null;
      const outputTokens = response.usageMetadata?.candidatesTokenCount ?? null;
      const totalTokens =
        response.usageMetadata?.totalTokenCount ??
        (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null);

      return {
        provider: 'gemini',
        model: req.model,
        content: response.text ?? '',
        usage: { inputTokens, outputTokens, totalTokens },
        latencyMs: Date.now() - started,
        finishReason: response.candidates?.[0]?.finishReason ?? null,
      };
    } catch (err) {
      throw mapGeminiError(err);
    }
  }

  async generateStructured<T>(req: AiStructuredRequest<T>): Promise<AiNormalizedResponse & { parsed: T }> {
    if (!this.client) {
      throw new ProviderError('gemini', 'Gemini API key is not configured', { retryable: false });
    }
    const started = Date.now();
    const { systemInstruction, contents } = this.buildContents(req);
    try {
      const response = await this.client.models.generateContent({
        model: req.model,
        contents,
        config: {
          systemInstruction,
          maxOutputTokens: req.maxTokens,
          temperature: req.temperature ?? 0.2,
          responseMimeType: 'application/json',
          abortSignal: req.signal,
        },
      });
      const rawText = response.text ?? '';
      let jsonObj: unknown;
      try {
        jsonObj = JSON.parse(rawText);
      } catch {
        throw new ProviderError('gemini', 'Gemini returned invalid JSON for structured output', { retryable: false });
      }
      const parsed = req.schema.safeParse(jsonObj);
      if (!parsed.success) {
        throw new ProviderError('gemini', 'Gemini structured output failed schema validation', { retryable: false });
      }

      const inputTokens = response.usageMetadata?.promptTokenCount ?? null;
      const outputTokens = response.usageMetadata?.candidatesTokenCount ?? null;
      const totalTokens =
        response.usageMetadata?.totalTokenCount ??
        (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null);

      return {
        provider: 'gemini',
        model: req.model,
        content: rawText,
        parsed: parsed.data,
        usage: { inputTokens, outputTokens, totalTokens },
        latencyMs: Date.now() - started,
        finishReason: response.candidates?.[0]?.finishReason ?? null,
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      throw mapGeminiError(err);
    }
  }

  async *streamText(req: AiGenerateRequest): AsyncIterable<AiStreamChunk> {
    if (!this.client) {
      throw new ProviderError('gemini', 'Gemini API key is not configured', { retryable: false });
    }
    const { systemInstruction, contents } = this.buildContents(req);
    try {
      const stream = await this.client.models.generateContentStream({
        model: req.model,
        contents,
        config: {
          systemInstruction,
          maxOutputTokens: req.maxTokens,
          temperature: req.temperature,
          abortSignal: req.signal,
        },
      });
      for await (const chunk of stream) {
        yield { delta: chunk.text ?? '', done: false };
      }
      yield { delta: '', done: true };
    } catch (err) {
      throw mapGeminiError(err);
    }
  }
}
