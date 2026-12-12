# SYNAPSE — Implementation Plan

## 1. Current architecture assessment
The repo holds a first-pass scaffold. It is **not** the target architecture:

| Area | Current | Target |
|---|---|---|
| Database | PostgreSQL (`pg`, raw SQL) | Firestore, multi-tenant under `organizations/{orgId}` |
| Auth | none | Firebase Auth + ID-token verification + RBAC |
| Backend | Express routes call the DB directly, no validation | Express + Zod + service layer + tenant authz |
| Agents | keyword-matching stubs, no LLM | LangGraph + LangChain + model router (Gemini/OpenAI) |
| Approvals | rows created, no lifecycle/executor | PENDING→APPROVED→EXECUTING→COMPLETED / REJECTED, expiry, idempotency, audit |
| Integrations | mock email provider | Gmail + Calendar OAuth (needs credentials) |
| Frontend | Tailwind, state-based nav, basic pages | shadcn/ui, router, auth, Recharts, Axios, dark mode |
| Tests | none | Vitest/Jest + Firestore emulator + rules tests |
| Firebase config | none | `firebase.json`, rules, indexes, functions, hosting |

Working and reusable: Vite/React/TS/Tailwind build, Express/TS skeleton (typecheck and build pass), folder layout, agent/agent-type structure, page list.
To be replaced: the `pg`-based `config/db.ts`, all `modules/*/*.routes.ts` data access, `database/*.sql` (kept until migration finishes, then retired).

## 2. Missing components
Auth/org/RBAC, Zod schemas, Firestore data layer, rules + rule tests, model router, LangGraph graphs, tool allowlist, approval executor, Gmail/Calendar clients, PDF invoices, Cloud Functions, App Check, rate limiting, router/shadcn UI, tests, deployment configs.

## 3. Firebase setup requirements (user action needed)
- A Firebase project (Blaze plan required for Cloud Functions / Cloud Run / Secret Manager).
- Enable Auth providers: Email/Password, Google. Create Firestore (native), Storage, App Check (reCAPTCHA Enterprise).
- Service account / Application Default Credentials for the backend (never committed).
- Google Cloud OAuth client (Gmail + Calendar), consent screen.
- Gemini and OpenAI API keys, stored in Secret Manager.
- Install tooling: Firebase CLI (`npm i -g firebase-tools`, not present here), Java (Firestore emulator), gcloud (not verified here).

## 4. Database structure
As specified in the master prompt: `users/`, `organizations/{orgId}` and sub-collections members, customers, leads, interactions, emails, invoices, payments, meetings, tasks, notifications, integrations, ai_conversations, agent_runs, agent_actions, approvals, plus `analytics_summaries`, `audit_logs`, `ai_usage`. Every doc carries `orgId`, `createdAt`, `updatedAt`, `createdBy`. Role is stored in `members/{uid}` and mirrored as a custom claim only as a hint; the backend always re-reads membership.

## 5. Sequence
Phases 1–13 as in the master prompt. Phase 1 = Firebase config + docs; Phase 2 = auth/org/RBAC middleware and endpoints with emulator tests.

## 6. Risks and dependencies
- No credentials available: Gmail/Calendar/Gemini/OpenAI/App Check cannot be verified live. They will be built behind interfaces and tested with fakes, and documented as **not live**.
- Firebase CLI/emulator and Java are not installed; rules and integration tests cannot run until they are.
- The npm registry sandbox blocks installs; installs need to run outside the sandbox.
- LangGraph/LangChain APIs change quickly; versions will be pinned.
- Replacing Postgres with Firestore is a breaking change to the existing scaffold routes.
