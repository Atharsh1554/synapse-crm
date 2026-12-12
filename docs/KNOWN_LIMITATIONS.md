# SYNAPSE – Known Limitations & Production Blockers

1. **In-Memory Rate Limiting (`express-rate-limit`):**
   - Currently uses the default in-memory store per Node.js process. In multi-instance Cloud Run deployments, rate-limit counters are not shared across instances.
   - **Mitigation before Production:** Attach a shared store (e.g., `rate-limit-redis` backed by Google Cloud Memorystore Redis) to `app.ts` and `ai.routes.ts`.

2. **Live External Integrations Not Yet Verified Against Live Credentials:**
   - **Gemini & OpenAI Providers:** Verified with unit/emulator tests using mocked adapters; live API calls require real `GEMINI_API_KEY` / `OPENAI_API_KEY` in Staging.
   - **Gmail & Google Calendar OAuth:** Verified end-to-end with mocked `googleapis` clients; live OAuth consent, token refresh, and message/event sync require a configured Google Cloud OAuth app and test account.
   - **Firebase Cloud Messaging (FCM):** Verified token encryption, preference filtering, and invalid-token cleanup with a mock `FcmMessagingAdapter`; live push delivery requires a real Firebase project and VAPID/device tokens.

3. **Firebase App Check Not Enforced in Backend Express Middleware:**
   - App Check is documented for Firebase Hosting/Auth/Firestore, but custom Express routes do not yet verify `X-Firebase-AppCheck` headers. Add `admin.appCheck().verifyToken(...)` middleware before public production launch.

4. **Analytics Query Upper Bound:**
   - `AnalyticsService` paginates up to 2,500 documents per collection (`5 × 500`) and explicitly reports `dataCompleteness.complete: false` with `truncatedCollections` if exceeded. Organizations exceeding 2,500 records per collection should migrate to incremental Cloud Function counter aggregates.

5. **Cloud Functions Transitive Dependency Audit:**
   - `synapse/functions` reports 8 moderate transitive `uuid < 11.1.1` advisories via `firebase-admin ^13.0.0`. Upgrading to `firebase-admin@14.x` is a breaking change deferred for Staging testing.

6. **Legacy PostgreSQL Files Preserved:**
   - `synapse/database/*.sql`, `backend/src/config/db.ts`, and unmounted `backend/src/modules/*` remain in the repository per migration policy and are not mounted in `app.ts`.
