# Firestore Data Model

All tenant data is scoped under `organizations/{orgId}/`. Every tenant document carries:
- `orgId`: string (matches parent org document ID)
- `createdAt`, `updatedAt`: Firestore server timestamps (hydrated to ISO-8601 strings)
- `createdBy`: UID of the acting user
- `version`: integer incremented on every update for optimistic concurrency

Validation schemas live in `backend/src/schemas/`.

## Collections

| Collection Path | ID Strategy | Key Fields & Enums |
|---|---|---|
| `users/{uid}` | Firebase Auth UID | `email`, `displayName`, `defaultOrgId` |
| `organizations/{orgId}` | Auto-ID | `name`, `ownerUid`, `settings` (`timezone`, `defaultCurrency`, `aiApprovalRequired`, `invoicePrefix`) |
| `organizations/{orgId}/members/{uid}` | Member UID | `uid`, `email`, `role` (`owner \| admin \| manager \| employee`) |
| `organizations/{orgId}/customers/{id}` | Auto-ID (email unique per org) | `name`, `email`, `phone`, `company`, `status` (`lead \| active \| inactive \| churned \| vip`), `lifetimeValue`, `tags`, `lastInteractionAt` |
| `organizations/{orgId}/leads/{id}` | Auto-ID | `name`, `email`, `source`, `status` (`new \| contacted \| qualified \| proposal \| won \| lost`), `priority` (`low \| medium \| high \| urgent`), `estimatedValue`, `convertedCustomerId` |
| `organizations/{orgId}/interactions/{id}` | Auto-ID | `customerId`, `leadId`, `type` (`call \| email \| meeting \| note \| task`), `summary`, `occurredAt` |
| `organizations/{orgId}/emails/{id}` | Auto-ID | `customerId`, `direction` (`inbound \| outbound`), `from`, `to[]`, `subject`, `bodyText`, `status`, `priority`, `aiDrafted`, `gmailMessageId` |
| `organizations/{orgId}/invoices/{id}` | Auto-ID (`invoiceNumber` unique per org) | `customerId`, `invoiceNumber`, `lineItems[]`, `subtotal`, `taxRatePercent`, `taxAmount`, `discountAmount`, `totalAmount`, `amountPaid`, `currency`, `status`, `dueDate` |
| `organizations/{orgId}/payments/{id}` | Auto-ID | `invoiceId`, `customerId`, `amount`, `currency`, `method`, `paidAt` |
| `organizations/{orgId}/meetings/{id}` | Auto-ID | `customerId`, `title`, `startTime`, `endTime`, `attendees[]`, `googleEventId`, `status` |
| `organizations/{orgId}/tasks/{id}` | Auto-ID | `customerId`, `title`, `priority`, `status` (`todo \| in_progress \| done \| blocked`), `dueDate`, `assigneeUid`, `aiGenerated` |
| `organizations/{orgId}/notifications/{id}` | Auto-ID | `userId`, `type`, `title`, `body`, `read`, `readAt` |
| `organizations/{orgId}/integrations/{provider}` | Provider (`gmail \| google_calendar`) | `accountEmail`, `scopes[]`, `status`, `encryptedRefreshToken` (server-only) |
| `organizations/{orgId}/ai_conversations/{id}` | Auto-ID | `userId`, `title`, `messageCount`, `lastMessageAt` |
| `organizations/{orgId}/ai_conversations/{id}/messages/{msgId}` | Auto-ID | `conversationId`, `role` (`user \| assistant \| system`), `content`, `agentName`, `runId` |
| `organizations/{orgId}/agent_runs/{id}` | Auto-ID | `conversationId`, `userId`, `userPrompt`, `modelUsed`, `status`, `totalTokens`, `estimatedCostUsd` |
| `organizations/{orgId}/agent_actions/{id}` | Auto-ID | `runId`, `agentName`, `toolName`, `inputSummary`, `outputSummary`, `status` |
| `organizations/{orgId}/approvals/{id}` | Auto-ID (`idempotencyKey` unique per org) | `runId`, `agentName`, `actionType`, `idempotencyKey`, `payload`, `reason`, `status` (`PENDING \| APPROVED \| EXECUTING \| COMPLETED \| REJECTED \| EXPIRED \| FAILED`), `expiresAt` |
| `organizations/{orgId}/audit_logs/{id}` | Auto-ID | `actorUid`, `action`, `targetType`, `targetId`, `details`, `createdAt` |

## Example Customer Document
```json
{
  "id": "cust_01HXYZ",
  "orgId": "org_01HABC",
  "name": "Elena Rostova",
  "email": "elena@novatech.io",
  "company": "NovaTech Systems",
  "status": "vip",
  "lifetimeValue": 48500,
  "tags": ["enterprise", "q4-renewal"],
  "version": 1,
  "createdBy": "uid_alice",
  "createdAt": "2026-12-12T10:00:00.000Z",
  "updatedAt": "2026-12-12T10:00:00.000Z"
}
```

## Pagination Strategy
All list endpoints use cursor-based pagination (`limit` clamped to `1..100`, default `25`, plus `cursor` document ID with `startAfter(cursorSnap)`).
