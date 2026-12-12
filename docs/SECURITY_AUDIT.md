# SYNAPSE – Phase 13 Security Audit

## 1. Executive Summary
A comprehensive security and production-readiness audit was conducted across the SYNAPSE frontend, Express backend, Firestore/Storage security rules, LangGraph multi-agent orchestration, Approval Execution pipeline, Google OAuth 2.0 integrations (Gmail & Calendar), Analytics, Notifications/FCM, and Cloud Functions.

**Classification:** **READY FOR STAGING** (pending live Cloud Run/Firebase project provisioning, live Google OAuth/AI/FCM credentials, Firebase App Check enforcement, and a shared Redis store for distributed rate limiting before production launch).

## 2. Vulnerabilities Discovered & Fixed

| ID | Severity | Component | Finding | Fix Implemented |
| --- | --- | --- | --- | --- |
| SEC-01 | Medium | `backend/src/middleware/logger.middleware.ts` | Logged `req.originalUrl`, which includes query strings and could expose OAuth `code` and `state` parameters on `/api/integrations/google/callback` in Cloud Logging. | Switched logging to `req.path` (omitting query strings) with structured JSON output and `x-request-id` correlation headers. |
| SEC-02 | Medium | `backend/src/notifications/fcm.service.ts` & `backend/src/server.ts` | Stored FCM device registration tokens in plaintext (`token` field) in `users/{uid}/fcm_tokens/{hash}`. | Added AES-256-GCM encryption (`encryptToken` / `decryptToken`) keyed by `INTEGRATION_ENCRYPTION_KEY`, storing `encryptedToken` and removing plaintext `token` when configured. |
| SEC-03 | Medium | `backend/src/analytics/analytics.service.ts` | Queries were capped at `.limit(500)` and silently returned partial totals without indicating truncation. | Replaced with bounded cursor pagination (up to 5 pages × 500 = 2,500 documents per collection) and added `dataCompleteness: { complete, truncatedCollections }` to `AnalyticsSummary`. |
| SEC-04 | Medium | `backend/src/firebase/firestore.ai.repository.ts` & `backend/src/approvals/approval.execution.service.ts` | Stale `EXECUTING` approval recovery (`> 60s`) lacked a fencing lease token, creating a race condition if two workers recovered the same approval concurrently. | Added `executionLeaseId` generation on transition to `EXECUTING` and `expectedLeaseId` verification on `COMPLETED` / `FAILED` transitions inside Firestore transactions. |
| SEC-05 | Low | `firestore.rules` | `oauth_states`, `ai_usage`, `ai_usage_daily`, and `ai_idempotency` relied only on the default catch-all deny rule rather than explicit deny blocks. | Added explicit `allow read, write: if false;` rules for `/oauth_states/{id}` and `organizations/{orgId}/ai_usage`, `ai_usage_daily`, and `ai_idempotency`. |
| SEC-06 | Low | `backend/src/integrations/integrations.routes.ts` | OAuth callback did not explicitly handle Google `?error=access_denied` redirects before state validation. | Added explicit `400 { error: 'oauth_denied' }` handling when Google returns an OAuth error query parameter. |

## 3. Verified Security Controls

- **Authentication & RBAC:** Every protected API verifies Firebase ID tokens via `FirebaseTokenVerifier` (`adminAuth().verifyIdToken`), resolves active organization membership from Firestore (`authorizeTenant`), and enforces Owner / Admin / Manager / Employee role hierarchies on the backend.
- **Firestore & Storage Rules:** Default-deny posture (`firestore.rules`, `storage.rules`). All client writes to CRM, approvals, audit logs, integrations, OAuth states, and AI collections are denied; mutations occur exclusively through the authenticated Express backend.
- **Approval Lifecycle:** Enforces `PENDING -> APPROVED -> EXECUTING -> COMPLETED` (plus `REJECTED`, `EXPIRED`, `FAILED`), blocks self-approval/self-rejection, revalidates approver membership and role at execution time, verifies SHA-256 `payloadHash` integrity, and fences stale `EXECUTING` recovery with `executionLeaseId`.
- **AI & Agent Safety:** Tool registry injects verified `TenantContext` from the backend (never from model arguments), sanitizes untrusted CRM/email strings, enforces recursion/tool-call/token/cost limits, and requires explicit human approval for external side effects (`send_email`, `create_calendar_event`, `update_calendar_event`, `cancel_calendar_event`, `create_meeting`, `send_payment_reminder`).
- **Google OAuth 2.0:** Single-use CSRF `state` stored in Firestore `oauth_states`, redirect URI allowlist enforcement, AES-256-GCM encrypted refresh token storage, and disconnect/revocation support.

## 4. Dependency Vulnerability Summary (`npm audit --omit=dev`)

- `synapse/backend`: **0 vulnerabilities**
- `synapse/frontend`: **0 vulnerabilities**
- `synapse/functions`: **8 moderate** transitive vulnerabilities in `uuid < 11.1.1` (via `gaxios` -> `google-gax` -> `@google-cloud/firestore` -> `firebase-admin ^13.0.0`). Resolving requires a major upgrade to `firebase-admin@14.6.0`, deferred until Functions regression verification against a live/upgraded workspace.
