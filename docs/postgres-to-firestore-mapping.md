# PostgreSQL to Firestore Migration Mapping

Legacy SQL files in `database/schema.sql` and `backend/src/modules/*` are preserved until Phase 4+ migration is complete.

| PostgreSQL Table | Firestore Path | Key Structural Changes |
|---|---|---|
| `customers` | `organizations/{orgId}/customers/{id}` | Added `orgId` scoping, `tags[]`, `lastInteractionAt`, `version`. Email uniqueness enforced transactionally per org. |
| *(new)* | `organizations/{orgId}/leads/{id}` | Separated leads from `customers.status = 'lead'` into a dedicated pipeline collection with atomic `convertToCustomer` transaction. |
| *(new)* | `organizations/{orgId}/interactions/{id}` | Timeline log linked by `customerId` or `leadId`. |
| `emails` | `organizations/{orgId}/emails/{id}` | Added `from`, `to[]`, `priority`, `aiSummary`, `gmailMessageId`, `gmailThreadId`. |
| `invoices` | `organizations/{orgId}/invoices/{id}` | Embedded `lineItems[]` on the invoice document; server-calculated `subtotal`, `taxAmount`, `totalAmount`, `amountPaid`. |
| *(new)* | `organizations/{orgId}/payments/{id}` | Tracks partial/full payments linked to `invoiceId`, recorded transactionally with invoice `amountPaid`. |
| `meetings` | `organizations/{orgId}/meetings/{id}` | Added `attendees[]`, `googleEventId`. |
| `tasks` | `organizations/{orgId}/tasks/{id}` | Replaced `assigned_agent` string with `assigneeUid` + `aiGenerated` boolean. |
| `approvals` | `organizations/{orgId}/approvals/{id}` | Added `idempotencyKey`, `expiresAt`, `executedAt`, `executionError`, and strict state machine (`PENDING -> APPROVED -> EXECUTING -> COMPLETED`). |
| `agent_runs` | `organizations/{orgId}/agent_runs/{id}` + `agent_actions/{id}` | Split tool invocations into `agent_actions` and added token/cost tracking. |
