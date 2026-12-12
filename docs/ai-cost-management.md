# AI Cost Management & Usage Tracking

Tracked per request in `organizations/{orgId}/ai_usage/{id}` and aggregated daily in `organizations/{orgId}/ai_usage_daily/{YYYY-MM-DD}`:

- **Recorded Fields**: `orgId`, `userId`, `conversationId`, `provider`, `model`, `inputTokens`, `outputTokens`, `totalTokens`, `estimatedCostUsd`, `latencyMs`, `status`, `date`.
- **No Fabricated Metrics**: If a provider omits token counts or a model lacks configured pricing, `null` is recorded rather than inventing numbers.
- **Configurable Limits**:
  - `AI_MAX_TOKENS_PER_REQUEST` (default `2048`)
  - `AI_REQUEST_TIMEOUT_MS` (default `20000`)
  - `AI_DAILY_ORG_TOKEN_LIMIT` (default `250000`)
  - `AI_DAILY_USER_TOKEN_LIMIT` (default `50000`)
  - `AI_DAILY_ORG_COST_LIMIT_USD` (default `10`)
