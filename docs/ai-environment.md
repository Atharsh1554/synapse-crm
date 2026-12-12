# AI Environment Configuration

## Backend Variables (`backend/.env`, ignored by Git)
- `GEMINI_API_KEY` — Google Gemini API key (Google AI Studio / Secret Manager)
- `OPENAI_API_KEY` — OpenAI API key (Secret Manager in production)
- `AI_PRIMARY_GEMINI_MODEL` — Default `gemini-2.5-flash`
- `AI_PRIMARY_OPENAI_MODEL` — Default `gpt-4o-mini`
- `AI_REQUEST_TIMEOUT_MS` — Default `20000`
- `AI_MAX_TOKENS_PER_REQUEST` — Default `2048`
- `AI_DAILY_ORG_TOKEN_LIMIT` — Default `250000`
- `AI_DAILY_USER_TOKEN_LIMIT` — Default `50000`
- `AI_DAILY_ORG_COST_LIMIT_USD` — Default `10`

## Production (Google Cloud Run)
Store `GEMINI_API_KEY` and `OPENAI_API_KEY` in Google Secret Manager and mount them as environment variables on the Cloud Run service. Never commit `.env` or credential JSON files.
