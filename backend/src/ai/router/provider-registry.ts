import type { AiProvider, AiProviderName } from '../providers/ai-provider.interface.js';

export class ProviderRegistry {
  private readonly providers = new Map<AiProviderName, AiProvider>();

  register(provider: AiProvider): void {
    this.providers.set(provider.name, provider);
  }

  get(name: AiProviderName): AiProvider | undefined {
    return this.providers.get(name);
  }

  listConfigured(): AiProviderName[] {
    return [...this.providers.values()].filter((p) => p.isConfigured()).map((p) => p.name);
  }

  hasAnyConfigured(): boolean {
    return this.listConfigured().length > 0;
  }
}
