# Firestore Security & Authorization Model

## Defense in Depth
1. **Firestore Security Rules (`firestore.rules`)** protect direct client SDK access:
   - Default deny on all unmatched paths.
   - Requires `request.auth != null && request.auth.token.email_verified == true`.
   - All writes from clients are denied (`allow write: if false;`).
   - `integrations` and all nested paths deny both reads and writes (`allow read, write: if false;`) so OAuth refresh tokens are never exposed to clients.
2. **Backend Admin SDK Enforcement**:
   - The Firebase Admin SDK bypasses Firestore Security Rules.
   - Every backend operation must first call `requireAuth` (verifying ID token + revocation) and `authorizeTenant(orgRepo, orgId, actorUid, minRole)` which reads membership from Firestore.
   - Client-supplied `orgId`, `role`, or `createdBy` values are never trusted for authorization.

## Access Matrix (Client Direct Reads)

| Collection | Unauthenticated / Unverified | Non-Member | Employee | Manager | Admin | Owner | Client Write |
|---|---|---|---|---|---|---|---|
| `users/{uid}` (own) | Deny | Read own | Read own | Read own | Read own | Read own | Deny |
| `organizations/{orgId}` | Deny | Deny | Read | Read | Read | Read | Deny |
| `members/{uid}` | Deny | Deny | Read | Read | Read | Read | Deny |
| CRM (`customers`, `leads`, `interactions`, `emails`, `invoices`, `payments`, `meetings`, `tasks`) | Deny | Deny | Read | Read | Read | Read | Deny |
| `notifications/{id}` | Deny | Deny | Read own | Read own | Read own | Read own | Deny |
| `ai_conversations/{id}` & `messages` | Deny | Deny | Read own | Read own | Read all | Read all | Deny |
| `approvals`, `agent_runs`, `agent_actions` | Deny | Deny | Deny | Read | Read | Read | Deny |
| `audit_logs/{id}` | Deny | Deny | Deny | Deny | Read | Read | Deny |
| `integrations/{id}` | Deny | Deny | Deny | Deny | Deny | Deny | Deny |
