# Model Routing & Fallback

Configured centrally in `backend/src/ai/router/model-config.ts`:

| Task Type | Primary | Fallback |
|---|---|---|
| `general_chat` | `gemini` (`gemini-2.5-flash`) | `openai` (`gpt-4o-mini`) |
| `crm_summarization` | `gemini` (`gemini-2.5-flash`) | `openai` (`gpt-4o-mini`) |
| `email_summarization` | `gemini` (`gemini-2.5-flash`) | `openai` (`gpt-4o-mini`) |
| `invoice_analysis` | `openai` (`gpt-4o-mini`) | `gemini` (`gemini-2.5-flash`) |
| `business_intelligence` | `openai` (`gpt-4o`) | `gemini` (`gemini-2.5-pro`) |
| `complex_planning` | `openai` (`gpt-4o-mini`) | `gemini` (`gemini-2.5-flash`) |

## Execution Policy
1. Checks `provider.isConfigured()` and `provider.capabilities.structuredOutput` before dispatching.
2. Enforces per-request `timeoutMs` (`AI_REQUEST_TIMEOUT_MS`, default 20s) via `AbortController`.
3. Retries retryable errors (`429`, `5xx`, timeouts) with exponential backoff (`maxRetries = 2`).
4. Falls back to the secondary configured provider if the primary exhausts retries or fails.
5. Validates JSON output against `ManagerPlanSchema` with Zod.
