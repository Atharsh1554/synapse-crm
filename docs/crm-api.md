# SYNAPSE CRM Backend APIs

All endpoints under `/api/*` require:
1. `Authorization: Bearer <Firebase ID Token>`
2. `x-org-id: <orgId>` header (optional only when the user belongs to a single organization)

Every response uses a consistent JSON envelope:
- Success: `{ "data": <payload> }` (or `204 No Content` for deletions)
- Error: `{ "error": "<code>", "message": "<human-readable>", "issues"?: [...] }`

## Endpoints & Required Minimum Roles

| Module | Method & Path | Min Role | Notes |
|---|---|---|---|
| **Customers** | `GET /api/customers` | `employee` | Supports `status`, `search`, `limit`, `cursor` |
| | `GET /api/customers/:id` | `employee` | Org-scoped |
| | `POST /api/customers` | `employee` | Unique email per org; audit logged |
| | `PATCH /api/customers/:id` | `employee` | Optional `if-match-version` optimistic lock |
| | `POST /api/customers/:id/archive` | `manager` | Sets `status: 'inactive'` |
| | `GET /api/customers/:id/interactions` | `employee` | Paginated interaction timeline |
| **Leads** | `GET /api/leads` | `employee` | Supports `status`, `priority`, `assignedUid`, `limit`, `cursor` |
| | `GET /api/leads/:id` | `employee` | Org-scoped |
| | `POST /api/leads` | `employee` | Validates assignee is an org member |
| | `PATCH /api/leads/:id` | `employee` | Updates status, priority, fields |
| | `POST /api/leads/:id/assign` | `manager` | Assigns lead to verified org member |
| | `POST /api/leads/:id/convert` | `employee` | Transactional lead -> customer conversion |
| | `POST /api/leads/:id/archive` | `manager` | Sets `status: 'lost'` |
| **Interactions** | `GET /api/interactions` | `employee` | Filter by `customerId` or `leadId` |
| | `POST /api/interactions` | `employee` | Verifies linked customer/lead exists in org |
| **Invoices** | `GET /api/invoices` | `employee` | Filter by `status`, `customerId` |
| | `GET /api/invoices/:id` | `employee` | Org-scoped |
| | `POST /api/invoices` | `manager` | Server computes `subtotal`, `taxAmount`, `totalAmount` |
| | `PATCH /api/invoices/:id` | `manager` | Recomputes totals server-side; blocks paid/cancelled |
| | `POST /api/invoices/:id/cancel` | `admin` | Blocks cancelling paid invoices |
| **Payments** | `GET /api/payments` | `employee` | Filter by `invoiceId` |
| | `POST /api/payments` | `manager` | Transactional; prevents overpayment & duplicate `reference` |
| **Meetings** | `GET /api/meetings` | `employee` | Filter by `status`, `customerId` |
| | `GET /api/meetings/:id` | `employee` | Org-scoped |
| | `POST /api/meetings` | `employee` | Validates `endTime > startTime` & detects schedule conflicts |
| | `PATCH /api/meetings/:id` | `employee` | Re-checks schedule conflicts |
| | `POST /api/meetings/:id/cancel` | `employee` | Sets `status: 'cancelled'` |
| **Tasks** | `GET /api/tasks` | `employee` | Filter by `status`, `priority`, `assigneeUid` |
| | `GET /api/tasks/:id` | `employee` | Org-scoped |
| | `POST /api/tasks` | `employee` | Validates assignee is an org member |
| | `PATCH /api/tasks/:id` | `employee` | Updates status/priority/assignee |
| | `DELETE /api/tasks/:id` | `manager` | Audit logged |
| **Notifications** | `GET /api/notifications` | `employee` | Strictly scoped to caller's UID |
| | `POST /api/notifications/:id/read` | `employee` | Marks caller's own notification read |
