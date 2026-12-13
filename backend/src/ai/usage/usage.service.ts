import { HttpError } from '../../common/errors.js';
import type { AiProviderName } from '../providers/ai-provider.interface.js';
import { AI_LIMITS } from '../router/model-config.js';

export class AiQuotaExceededError extends HttpError {
  constructor(message: string) {
    super(429, message, 'ai_quota_exceeded');
  }
}

export interface AiUsageRecordInput {
  orgId: string;
  userId: string;
  conversationId: string | null;
  provider: AiProviderName;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  estimatedCostUsd: number | null;
  latencyMs: number;
  status: 'completed' | 'failed';
}

export interface DailyUsageSummary {
  date: string;
  orgTokens: number;
  orgCostUsd: number;
  requestCount: number;
  userTokens: number;
}

export interface UsageRepository {
  record(input: AiUsageRecordInput): Promise<void>;
  getDailySummary(orgId: string, userId: string, dateKey?: string): Promise<DailyUsageSummary>;
}

export class AiUsageService {
  constructor(
    private readonly repo: UsageRepository,
    private readonly limits: {
      dailyOrgTokenLimit: number;
      dailyUserTokenLimit: number;
      dailyOrgCostLimitUsd: number;
      dailyOrgRequestLimit?: number;
    } = {
      dailyOrgTokenLimit: AI_LIMITS.dailyOrgTokenLimit,
      dailyUserTokenLimit: AI_LIMITS.dailyUserTokenLimit,
      dailyOrgCostLimitUsd: AI_LIMITS.dailyOrgCostLimitUsd,
      dailyOrgRequestLimit: AI_LIMITS.dailyOrgRequestLimit,
    },
  ) {}

  async checkLimits(orgId: string, userId: string): Promise<DailyUsageSummary> {
    const summary = await this.repo.getDailySummary(orgId, userId);
    if (this.limits.dailyOrgRequestLimit !== undefined && summary.requestCount >= this.limits.dailyOrgRequestLimit) {
      throw new AiQuotaExceededError('Organization daily AI request limit reached');
    }
    if (summary.orgTokens >= this.limits.dailyOrgTokenLimit) {
      throw new AiQuotaExceededError('Organization daily AI token limit reached');
    }
    if (summary.userTokens >= this.limits.dailyUserTokenLimit) {
      throw new AiQuotaExceededError('User daily AI token limit reached');
    }
    if (summary.orgCostUsd >= this.limits.dailyOrgCostLimitUsd) {
      throw new AiQuotaExceededError('Organization daily AI cost limit reached');
    }
    return summary;
  }

  recordUsage(input: AiUsageRecordInput): Promise<void> {
    return this.repo.record(input);
  }

  getSummary(orgId: string, userId: string): Promise<DailyUsageSummary> {
    return this.repo.getDailySummary(orgId, userId);
  }
}
