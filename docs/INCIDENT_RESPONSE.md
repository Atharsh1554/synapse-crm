# SYNAPSE – Incident Response Runbook

## 1. Suspected Secret or API Key Exposure
1. Immediately rotate the compromised credential in **Google Cloud Console / Secret Manager / OpenAI / Gemini** and deploy a new Secret Manager version (`latest`) to Cloud Run.
2. If `INTEGRATION_ENCRYPTION_KEY` is compromised:
   - Rotate the key, mark existing `organizations/{orgId}/integrations/{provider}` records as `revoked`, and require organization admins to re-authorize Google OAuth.
   - Invalidate stored `fcm_tokens` so clients re-register tokens under the new key.
3. Inspect `organizations/{orgId}/audit_logs` and Cloud Logging (filter by `requestId`) for unauthorized access.

## 2. Compromised User Account or Role Escalation
1. Revoke the user's Firebase refresh tokens via Firebase Admin SDK (`revokeRefreshTokens(uid)`) or disable the user in Firebase Console.
2. Remove or downgrade the user's membership in `organizations/{orgId}/members/{uid}`.
3. Pending approvals owned or reviewed by the user will fail execution because `ApprovalExecutionService.revalidateApprover` re-checks membership and role before every execution.

## 3. Runaway AI Costs or Provider Outage
1. Inspect `organizations/{orgId}/ai_usage_daily` for abnormal token/cost spikes.
2. Lower per-org daily limits or disable the offending organization's AI access while investigating.
3. If one AI provider (Gemini or OpenAI) experiences an outage, the `ModelRouter` automatically falls back to the secondary configured provider; remove the failing provider key from Secret Manager if persistent errors occur.

## 4. Erroneous or Stuck Approval Execution
1. `EXECUTING` approvals carry `executionStartedAtMs` and `executionLeaseId`. Stale executions older than 60 seconds can be safely recovered by a single worker using lease fencing.
2. For external side effects (`send_email`, `create_calendar_event`), verify provider confirmation IDs (`gmailMessageId`, `googleEventId`) in `audit_logs` before retrying.
