# 00 — Requirements (traceable checklist)

Source: "Machine Test: AI-Powered Customer Support Portal" (assessment PDF). This file restates every requirement with an ID so work can be traced and ticked off. Tick a box only when the feature works end-to-end **and** has the tests required by [`12-testing-and-quality.md`](./12-testing-and-quality.md).

- **Assessment duration:** 8–10 hours. **Deadline: 29-12-2026 before 6:00 PM.**
- **Stack mandated by the PDF → what we use**

| PDF says                     | We use                                                                                                                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React.js / Next.js           | React 19 (Vite SPA) + TanStack Router/Query + Tailwind v4                                                                                                                                                                              |
| Node.js + Express.js         | Node 24 + Express 5 (TypeScript)                                                                                                                                                                                                       |
| MySQL / PostgreSQL / MongoDB | PostgreSQL + Drizzle ORM                                                                                                                                                                                                               |
| REST API                     | REST, JSON, `/api/...`                                                                                                                                                                                                                 |
| JWT                          | JWT (HS256) Bearer tokens                                                                                                                                                                                                              |
| OpenAI / Gemini / Claude     | **Nemotron 3.5 Lightning through an OpenAI-compatible API** (Vercel AI SDK). Any model is acceptable; what is assessed is how well it is used (owner, 2026-12-30) — see [`08-ai-integration.md`](./08-ai-integration.md) §1.2 and D-31 |
| JavaScript / TypeScript      | TypeScript (strict)                                                                                                                                                                                                                    |

## 1. Roles

| Role          | DB value   | Created by                                       |
| ------------- | ---------- | ------------------------------------------------ |
| Customer      | `customer` | public registration                              |
| Support Agent | `agent`    | seed script only (never via public registration) |

## 2. Frontend requirements

### A. Registration & login — [M]

- [x] **FE-A1** Registration form: Full Name, Email, Password, Confirm Password, Register button.
- [x] **FE-A2** Validate all required fields (client **and** server).
- [x] **FE-A3** Validate email format.
- [x] **FE-A4** Password and confirm password must match.
- [x] **FE-A5** Prevent duplicate email registration (server `409`; UI shows field error).
- [x] **FE-A6** Show appropriate success and error messages.
- [x] **FE-A7** Secure login and logout (token handling, redirect rules, cache clear on logout) — [`04-auth-and-security.md`](./04-auth-and-security.md).

### B. Customer dashboard — [M]

- [x] **FE-B1** Create a new support ticket.
- [x] **FE-B2** View all own tickets.
- [x] **FE-B3** See ticket status.
- [x] **FE-B4** See ticket priority.
- [x] **FE-B5** View conversation history of a ticket.
- [x] **FE-B6** Add follow-up messages to existing tickets.
- [x] **FE-B7** Use the AI knowledge-base chatbot (see §4C).

### C. Support agent dashboard — [M]

- [x] **FE-C1** Stat cards: Total, New, Open, In Progress, Resolved.
- [x] **FE-C2** Ticket listing table.
- [x] **FE-C3** Search.
- [x] **FE-C4** Filter by status and priority.
- [x] **FE-C5** Filter by category.
- [x] **FE-C6** Assign tickets to support agents.
- [x] **FE-C7** Update ticket status.
- [x] **FE-C8** View customer information and conversation history.

### D. Ticket management — [M]

- [x] **FE-D1** Customer creates ticket with: Subject, Description, Category, Priority, Attachment (optional).
- [x] **FE-D2** Agent views ticket details.
- [x] **FE-D3** Agent replies to customer queries.
- [x] **FE-D4** Agent updates status.
- [x] **FE-D5** Agent assigns tickets.
- [x] **FE-D6** Agent adds **internal notes** (invisible to customers).

### UI quality — [M]

- [x] **FE-U1** Responsive and user-friendly (mobile → desktop) — [`07-ui-design.md`](./07-ui-design.md).

## 3. Backend requirements

### Auth APIs — [M]

- [x] **BE-A1** `POST /api/auth/register`
- [x] **BE-A2** `POST /api/auth/login`
- [x] **BE-A3** `GET /api/auth/profile`

### Ticket APIs — [M]

- [x] **BE-T1** `POST /api/tickets` — create
- [x] **BE-T2** `GET /api/tickets` — list, scoped by permissions
- [x] **BE-T3** `GET /api/tickets/:id` — details
- [x] **BE-T4** `PUT /api/tickets/:id` — update
- [x] **BE-T5** `DELETE /api/tickets/:id` — delete where permitted
- [x] **BE-T6** `POST /api/tickets/:id/messages` — add message/reply

### AI APIs — [M]

- [x] **BE-I1** `POST /api/ai/classify-ticket`
- [x] **BE-I2** `POST /api/ai/generate-response`
- [x] **BE-I3** `POST /api/ai/chat`

### Cross-cutting backend requirements — [M]

- [x] **BE-X1** JWT-based authentication.
- [x] **BE-X2** Reusable authentication **and** authorization middleware.
- [x] **BE-X3** Validate API request data.
- [x] **BE-X4** Proper error handling.
- [x] **BE-X5** Appropriate HTTP status codes.
- [x] **BE-X6** Customers cannot access other customers' tickets.
- [x] **BE-X7** Role-based access control.
- [x] **BE-X8** DB credentials and AI API keys in environment variables.

### Supporting endpoints we add (not in the PDF, required by the UI) — [M, derived]

- [x] **BE-S1** `GET /api/tickets/stats` — dashboard counters (agents).
- [x] **BE-S2** `GET /api/agents` — list agents for the "assign" dropdown (agents).
- [x] **BE-S3** `GET /api/tickets/:id/attachments/:attachmentId` — download attachment (authorized).
- [x] **BE-S4** `GET /api/health` — liveness/DB health (already exists, at `/api/v1/health` today).

## 4. AI requirements

### A. Ticket classification — [M]

On ticket submission the AI analyses the description and suggests:

- [x] **AI-A1** Category (Technical / Billing / Account / General)
- [x] **AI-A2** Priority (Low / Medium / High / Urgent)
- [x] **AI-A3** Issue summary
- [x] **AI-A4** Suggested resolution

### B. Response generation — [M]

- [x] **AI-B1** Analyse the customer query and generate a relevant response.
- [x] **AI-B2** Agent can **review and edit** the generated response.
- [x] **AI-B3** Agent can **approve and send** it.
- [x] **AI-B4** AI responses are **never sent automatically**.

### C. Knowledge-base chatbot — [M]

- [x] **AI-C1** Answers customer questions from predefined KB articles (examples: reset password, request refund, update account details, contact support).
- [x] **AI-C2** Loads the relevant knowledge and generates the answer from it. Knowledge = an **OKF bundle placed in the model's context**, escalating to retrieval/RAG only if the measured gate fails — [`15-knowledge-okf.md`](./15-knowledge-okf.md) §5.3.
- [x] **AI-C3** If nothing relevant exists, **say so** instead of inventing an answer (enforced in code: cited ids must exist and quoted evidence must literally appear in the cited article).
- [x] **AI-C4** Knowledge base is an OKF v0.2 bundle with `pnpm kb:lint` and `pnpm kb:sync` (owner's design choice).

### D. AI integration quality — [M]

- [x] **AI-D1** Secure API integration.
- [x] **AI-D2** API keys in environment variables.
- [x] **AI-D3** Proper error handling.
- [x] **AI-D4** Validate AI-generated responses.
- [x] **AI-D5** Handle API failures and rate limits.
- [x] **AI-D6** AI suggestions are reviewed before important actions are performed.

## 5. Database requirements — [M]

Minimum structures from the PDF (we add a few columns/tables; see [`02-database.md`](./02-database.md)):

- [x] **DB-1** `users` (id, name, email unique, password hashed, role, created_at)
- [x] **DB-2** `tickets` (id, customer_id, assigned_agent_id, subject, description, category, priority, status, created_at, updated_at)
- [x] **DB-3** `messages` (id, ticket_id, sender_id, message, created_at)
- [x] **DB-4** `knowledge_base` (id, title, content, category, created_at; plus `slug`, `updated_at`) — a read-only projection of the OKF bundle, not used for AI answers ([`15-knowledge-okf.md`](./15-knowledge-okf.md) §7)
- [x] **DB-5** Schema/migration files committed.
- [x] **DB-6** Passwords hashed — never plain text.

## 6. Security requirements — [M]

- [x] **SEC-1** bcrypt (or equivalent) password hashing.
- [x] **SEC-2** Protected APIs require valid authentication.
- [x] **SEC-3** Role-based permissions.
- [x] **SEC-4** Customers cannot view or modify other customers' tickets.
- [x] **SEC-5** API inputs validated.
- [x] **SEC-6** Sensitive credentials in environment variables.
- [x] **SEC-7** AI-generated output validated before processing.
- [x] **SEC-8** Errors don't expose passwords, tokens or sensitive server information.

## 7. Additional features — [S] (only after every [M] item is done)

Suggested order by value-for-effort (details in [`13-implementation-plan.md`](./13-implementation-plan.md)):

1. [ ] **ST-1** Pagination and advanced filtering _(pagination is built into the list API from day one; "advanced" = date range, assigned-to, sort)_
2. [ ] **ST-2** Ticket assignment **and reassignment** _(assignment is mandatory; reassignment falls out of the same endpoint)_
3. [ ] **ST-3** AI-powered ticket summarization _(the classification already produces a summary; this is the agent "TL;DR" UI)_
4. [ ] **ST-4** Dashboard charts and analytics
5. [ ] **ST-5** Ticket response-time tracking _(`first_response_at`, `resolved_at` columns are included from the start)_
6. [ ] **ST-6** Docker-based deployment _(a dev `docker-compose.yml` with Postgres is recommended earlier)_
7. [ ] **ST-7** AI response streaming (SSE)
8. [ ] **ST-8** Email notifications
9. [ ] **ST-9** RAG-based retrieval / vector database — _conditional: built only if the escalation gate in [`15-knowledge-okf.md`](./15-knowledge-okf.md) §5.3 is met (D-15, D-28). Until then the OKF context strategies (`full` → `index` → shortlist) are the documented, simpler workaround._

## 8. Deliverables — [M]

| #   | Deliverable                                                  | Where it will live                                                                 |
| --- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| 1   | Complete frontend source                                     | `apps/support-panel/`                                                              |
| 2   | Complete backend source                                      | `apps/support-api/`, `packages/*`                                                  |
| 3   | DB schema / migration files                                  | `packages/db/src/schema/`, `packages/db/drizzle/`                                  |
| 4   | GitHub repository link                                       | owner creates repo, pushes (repo is not yet a git repo)                            |
| 5   | `README.md` with install, env config, DB init, run both apps | `README.md`                                                                        |
| 6   | API documentation or Postman collection                      | `docs/03-api-reference.md` + `docs/postman/support-portal.postman_collection.json` |
| 7   | Screenshots of the completed app                             | `docs/screenshots/` (referenced from README)                                       |
| 8   | Live deployment URL (if available)                           | README header                                                                      |
| 9   | Brief doc on AI integration, prompts, technologies           | `docs/08-ai-integration.md` (+ summary in README)                                  |

## 9. Submission guidelines (affect how code is written)

- Clean, reusable, maintainable code; standard project structure.
- No hardcoded credentials.
- All mandatory features functional.
- No copied projects or templates.
- Owner must be able to explain implementation and technical decisions → keep code simple, keep [`14-decisions.md`](./14-decisions.md) current.
- **Disclose AI coding assistants** used (README section) and be able to explain all generated code.
