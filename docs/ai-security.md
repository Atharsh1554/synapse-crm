# AI Security Controls

1. **Authentication & Tenant Isolation**: All `/api/ai/*` routes require `requireAuth` + `requireActiveOrg`. Conversations are scoped to `organizations/{orgId}/ai_conversations` and restricted to the conversation owner (or org `owner`/`admin` for read-only audit).
2. **Rate Limiting**: Dedicated per-`orgId:uid` rate limiters (`aiLimiter` 30 req/min on chat/messages, `aiReadLimiter` 120 req/min on read/usage endpoints) keyed strictly on verified token/membership identity with `ipKeyGenerator` fallback.
   - **Production Note (Cloud Run)**: The current `express-rate-limit` store is in-memory per container instance. Multi-instance Cloud Run deployments should attach a shared store (e.g., Memorystore Redis) to enforce global rate limits across instances.
3. **Prompt Injection Defense**:
   - System instructions (`MANAGER_SYSTEM_PROMPT`) are strictly separated from user messages.
   - Untrusted user prompts are wrapped in `<untrusted_user_input>` tags (with tag-stripping sanitization).
   - No unrestricted database tools, shell/SQL/code execution, or arbitrary URL fetching exist in Phase 5.
4. **Output Validation & Redaction**: Responses are validated with `ManagerPlanSchema`. Logs and stored error messages pass through `redactSensitiveText` to strip bearer tokens and API key patterns.
5. **Key Protection**: `GEMINI_API_KEY` and `OPENAI_API_KEY` exist only on the backend and are never exposed to `frontend/.env*`.
