# Firestore Indexes

Defined in `firestore.indexes.json`.

## Composite Indexes
- `customers`: `(status ASC, createdAt DESC)` — filter customers by status sorted newest first.
- `leads`: `(status ASC, priority DESC, createdAt DESC)` — pipeline view by status and priority.
- `interactions`: `(customerId ASC, occurredAt DESC)` — customer interaction timeline.
- `emails`: `(customerId ASC, createdAt DESC)` and `(status ASC, createdAt DESC)` — customer email history and inbox/draft filtering.
- `invoices`: `(status ASC, dueDate ASC)` and `(customerId ASC, createdAt DESC)` — overdue detection and customer billing history.
- `payments`: `(invoiceId ASC, paidAt DESC)` — payments per invoice.
- `meetings`: `(customerId ASC, startTime ASC)` and `(status ASC, startTime ASC)` — upcoming schedule and customer meetings.
- `tasks`: `(status ASC, dueDate ASC)` and `(assigneeUid ASC, status ASC, dueDate ASC)` — task board and per-member queues.
- `notifications`: `(userId ASC, read ASC, createdAt DESC)` — unread notifications per user.
- `approvals`: `(status ASC, createdAt DESC)` — approval queue by status.
- `agent_runs`: `(status ASC, createdAt DESC)` — automation monitoring.
- `audit_logs`: `(actorUid ASC, createdAt DESC)` — audit filtering by actor.

## Collection Group Override
- `members.uid` (`COLLECTION_GROUP`, `ASCENDING`) — supports `listMembershipsForUser(uid)` across all organizations.

## Unsupported Queries (By Design)
- **Full-text substring search** (e.g. `LIKE '%acme%'` on customer names/notes) is not natively supported by Firestore indexes; prefix/exact filters or a dedicated search index will be handled at the service layer if needed.
- **Cross-organization CRM queries** are intentionally not indexed to preserve tenant isolation.
