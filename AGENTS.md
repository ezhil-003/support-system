# AGENTS.md — AI-Powered Customer Support Portal

> Read this file first. It is the entry point for every coding agent working in this repo.
> Detailed specs live in [`docs/`](./docs/README.md). **The docs are the contract** — implement what they say, and if you must deviate, update the doc in the same change and log it in [`docs/14-decisions.md`](./docs/14-decisions.md).

## 1. What this project is

A machine-test project: an **AI-powered customer support portal**.

- **Customers** register, log in, raise support tickets (with optional attachment), track status/priority, read the conversation, send follow-ups, and ask an AI chatbot questions answered from a knowledge base.
- **Support agents** see a dashboard (ticket counts), search/filter/paginate tickets, assign tickets, change status, reply, write internal notes, and use AI to classify tickets and **draft** replies (a human always reviews, edits and sends — AI never sends anything by itself).

Source of truth for the requirements: the assessment PDF, transcribed and traced in [`docs/00-requirements.md`](./docs/00-requirements.md).

**Deadline: 29-12-2026, 6:00 PM.** Mandatory features must be fully working before any stretch feature is started. See [`docs/13-implementation-plan.md`](./docs/13-implementation-plan.md).

## 2. Current state (as of 2026-12-28)

Only the **scaffold** exists. No product features are implemented yet.

| Area                          | Exists today                                                                                                                                                                                                       | To build                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/support-api`            | Express 5 app, helmet/cors/compression/rate-limit, wide-event logging, error + 404 handlers, graceful shutdown, env validation (t3-env), `/api/v1/health`, placeholder `/users` route returning **hardcoded data** | Auth, tickets, messages, AI, agents, stats, uploads. Replace `/api/v1` with `/api`. Delete the placeholder `users` route/controller/service/model and `utils/ApiError.ts` |
| `apps/support-panel`          | Vite + React 19 + TanStack Router (file-based) + TanStack Query + Tailwind v4 + React Compiler. One placeholder home route                                                                                         | Everything: auth pages, customer pages, agent pages, chatbot, UI kit                                                                                                      |
| `packages/result`             | `AppError` classes (`better-result` tagged errors), `AppErrors` factory, HTTP/log serializers                                                                                                                      | Add `RateLimitedError` (see [`10-error-handling.md`](./docs/10-error-handling.md))                                                                                        |
| `packages/logger`             | Pino + OTel + wide events + redaction + Express middleware                                                                                                                                                         | Use it; no changes expected                                                                                                                                               |
| `packages/db`                 | Drizzle + `pg` pool, `query()`/`tx()` returning `Result`, **placeholder `users` table**                                                                                                                            | Real schema, first migration, seed script                                                                                                                                 |
| `packages/contracts`          | — (does not exist)                                                                                                                                                                                                 | New: shared Zod schemas + enums used by API and panel                                                                                                                     |
| `apps/support-api/knowledge/` | Starter **OKF v0.2 bundle** (root `index.md` + 8 help articles, fictional demo policies)                                                                                                                           | Loader, `kb:lint`, `kb:sync`, context strategies ([`15-knowledge-okf.md`](./docs/15-knowledge-okf.md))                                                                    |
| AI model                      | —                                                                                                                                                                                                                  | **Gemma 4 26B A4B** (`gemma-4-26b-a4b-it`) via the **Gemini API**, behind an `AiProvider` interface ([`08-ai-integration.md`](./docs/08-ai-integration.md))               |
| Git                           | **Not a git repo yet**                                                                                                                                                                                             | Owner will `git init` and push to GitHub (deliverable)                                                                                                                    |

## 3. Doc map — what to read for which task

| If you are working on…                                            | Read                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------- |
| Anything (orientation)                                            | this file, [`docs/01-architecture.md`](./docs/01-architecture.md)   |
| What must be built / acceptance checklist                         | [`00-requirements.md`](./docs/00-requirements.md)                   |
| Business rules, ticket lifecycle, who-can-do-what                 | [`09-business-logic.md`](./docs/09-business-logic.md)               |
| Tables, enums, migrations, seed                                   | [`02-database.md`](./docs/02-database.md)                           |
| REST endpoints (request/response/errors)                          | [`03-api-reference.md`](./docs/03-api-reference.md)                 |
| Login, JWT, RBAC, security checklist                              | [`04-auth-and-security.md`](./docs/04-auth-and-security.md)         |
| Backend code structure & conventions                              | [`05-backend-guide.md`](./docs/05-backend-guide.md)                 |
| Frontend code structure & conventions                             | [`06-frontend-guide.md`](./docs/06-frontend-guide.md)               |
| Look & feel, pages, components, states                            | [`07-ui-design.md`](./docs/07-ui-design.md)                         |
| AI features, prompts, validation, failure handling                | [`08-ai-integration.md`](./docs/08-ai-integration.md)               |
| Knowledge base: OKF bundle, loader, context strategies, authoring | [`15-knowledge-okf.md`](./docs/15-knowledge-okf.md)                 |
| Error model, codes, frontend error UX                             | [`10-error-handling.md`](./docs/10-error-handling.md)               |
| Env vars, DB init, running, Docker, seed                          | [`11-environment-and-setup.md`](./docs/11-environment-and-setup.md) |
| Tests and quality gates                                           | [`12-testing-and-quality.md`](./docs/12-testing-and-quality.md)     |
| What to do next / ordering / deliverables                         | [`13-implementation-plan.md`](./docs/13-implementation-plan.md)     |
| Why a choice was made / open questions                            | [`14-decisions.md`](./docs/14-decisions.md)                         |

Per-workspace guidance: [`apps/support-api/AGENTS.md`](./apps/support-api/AGENTS.md), [`apps/support-panel/AGENTS.md`](./apps/support-panel/AGENTS.md), [`packages/AGENTS.md`](./packages/AGENTS.md).

## 4. Non-negotiable rules

These come straight from the assessment's security and AI requirements. Violating one fails the test.

**Security**

1. Passwords are hashed with bcrypt (`bcryptjs`, cost 12). Never store, log, or return a password or hash.
2. Every non-public endpoint goes through `authenticate`; role checks go through `authorize(...)` middleware. Public endpoints are only `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/health`.
3. **A customer must never read or modify another customer's ticket.** Enforce it in the service/query layer (`WHERE customer_id = :me`), not only in the UI. Foreign tickets answer `404`.
4. Public registration always creates role `customer`. The register body must **never** be able to set `role`. Agents are created by the seed script only.
5. Internal notes (`is_internal = true`) and AI analysis are filtered out **in the query layer** for customers, never just hidden in the UI.
6. All request input is validated with Zod (body, params, query). Unknown keys are rejected on write endpoints (no mass assignment).
7. Secrets (DB URL, JWT secret, AI keys) live only in environment variables. `.env` is git-ignored. Never hardcode, never log, never commit. Never print the contents of a real `.env` into chat/logs.
8. Error responses never contain stack traces (outside development), SQL, tokens, secrets, or raw upstream AI errors. `5xx` responses use a generic message.

**AI** 9. AI output is **never sent automatically**. `generate-response` returns a draft only; a human agent edits and sends it through the normal messages endpoint. 10. Every AI output is validated (Zod schema, enum membership, length caps, grounding check) before it is stored or returned. 11. The chatbot answers **only** from the knowledge-base articles (the OKF bundle in `apps/support-api/knowledge/`). No relevant article → say so; never invent an answer. Citations are verified in code (cited ids must exist, quoted evidence must literally appear in the article). **Use the simplest knowledge strategy that works** (whole bundle in context → OKF index selection → deterministic shortlist); retrieval/RAG with embeddings is a last resort that is only allowed after the measured gate in [`15-knowledge-okf.md`](./docs/15-knowledge-okf.md) §5.3 fails. 12. Ticket text and chat input are untrusted. They are delimited in the prompt and the model is told to treat them as data. AI output is rendered as plain text in the UI (never `dangerouslySetInnerHTML`). 13. AI failures (timeout, 429, 5xx, invalid output) must be handled: ticket creation still succeeds; the UI shows a clear message and a retry.

## 5. Repository layout

```
support-system/
├── AGENTS.md  CLAUDE.md  README.md
├── docs/                       # all specs (this is the contract)
├── apps/
│   ├── support-api/            # Express 5 + TypeScript (ESM, NodeNext), port 4000
│   └── support-panel/          # Vite + React 19 + TanStack Router/Query + Tailwind v4, port 3000
├── packages/
│   ├── result/                 # @support-system/result   — AppError + Result helpers
│   ├── logger/                 # @support-system/logger   — wide-event logging
│   ├── db/                     # @support-system/db       — Drizzle schema, pool, migrations
│   └── contracts/              # @support-system/contracts — NEW: shared Zod schemas/enums
├── pnpm-workspace.yaml         # workspaces + dependency catalog
├── vitest.config.ts            # one Vitest "project" per workspace
├── .oxlintrc.json  .oxfmtrc.json
```

Layering (backend): `routes → middlewares → controllers → services → @support-system/db`. Details in [`05-backend-guide.md`](./docs/05-backend-guide.md).

## 6. Commands (run from repo root)

```bash
pnpm install
pnpm dev                 # API (4000) + panel (3000) in parallel
pnpm dev:api | dev:panel
pnpm build:packages      # REQUIRED after editing anything in packages/* (apps consume packages/*/dist)
pnpm build               # packages, then both apps
pnpm lint | lint:fix     # Oxlint
pnpm format | format:check  # Oxfmt
pnpm test                # Vitest (all workspaces)
pnpm db:generate         # drizzle-kit: create SQL migration from schema changes
pnpm db:migrate          # apply migrations
pnpm db:push             # dev-only shortcut; do not use for the committed schema history
pnpm db:studio
pnpm kb:lint             # validate the OKF knowledge bundle (planned script, see docs/15)
pnpm kb:sync             # project the bundle into the knowledge_base table (planned script)
pnpm kb:eval             # run the golden-question set against the knowledge strategy (planned; gates any RAG escalation)
```

Before declaring any task done run: `pnpm lint && pnpm format:check && pnpm test && pnpm build`.

## 7. Conventions (short version)

- **TypeScript strict everywhere.** No `any` (Oxlint warns). Prefer `unknown` + narrowing. TS 7.1 comes from the pnpm catalog — do not pin another version.
- **Tooling is fixed:** Oxlint + Oxfmt only (no ESLint/Prettier/Biome), Vitest for tests, pnpm workspaces. Style: single quotes, semicolons, trailing commas, 80 cols, 2 spaces.
- **Backend is ESM/NodeNext:** relative and aliased imports need the `.js` suffix (`import x from '@/config/environment.js'`). `@/` → `apps/support-api/src`.
- **Frontend aliases:** `#/…` and `@/…` → `apps/support-panel/src`. Never hand-edit `src/routeTree.gen.ts` (generated by the router plugin).
- **Errors:** create them with `AppErrors.*` from `@support-system/result`. Services return `Result<T, AppError>`; controllers turn an `Err` into a thrown error handled by the central error handler. Do not create ad-hoc `new Error`/`ApiError` responses. See [`10-error-handling.md`](./docs/10-error-handling.md).
- **Logging:** use `appLogger` (wide events). Attach business context with `appLogger.current().business('tickets', {...})`. No `console.*` (Oxlint warns). Never log request bodies, ticket text, prompts, passwords, or tokens.
- **API envelope:** success `{ success: true, data, meta? }`, failure `{ success: false, error: { code, message, details? } }`. JSON keys are `camelCase`; DB columns are `snake_case`.
- **Shared types:** enums and request/response Zod schemas live in `@support-system/contracts`; do not redefine them in either app.
- **Dependencies:** add shared versions to the `catalog:` in `pnpm-workspace.yaml`. pnpm enforces `minimumReleaseAge` — if a brand-new version is refused, choose an older one; do not disable the policy. Native build scripts are blocked except `esbuild`/`lightningcss` (that is why `bcryptjs`, not `bcrypt`).
- **Comments:** only where the _why_ is non-obvious. Code must be explainable by the owner in an interview (assessment rule).

## 8. How to work

1. Read this file, then the docs for your task (table in §3). Check [`13-implementation-plan.md`](./docs/13-implementation-plan.md) for the current phase.
2. Backend and frontend can proceed in parallel once `packages/contracts` and [`03-api-reference.md`](./docs/03-api-reference.md) are fixed — the API reference is the interface between them.
3. Implement the smallest vertical slice that satisfies the acceptance checklist in [`00-requirements.md`](./docs/00-requirements.md); tick the boxes you complete.
4. Add tests for business rules and every authorization rule (see [`12-testing-and-quality.md`](./docs/12-testing-and-quality.md)).
5. Run the quality gate (§6). Fix, don't suppress.
6. If behaviour or a contract changed, update the relevant doc and [`03-api-reference.md`](./docs/03-api-reference.md) in the same change.

## 9. Don'ts

- Don't commit `.env*` (except `.env.example`), uploads, or `dist/`.
- Don't edit a migration that has been committed — add a new one.
- Don't add features outside [`00-requirements.md`](./docs/00-requirements.md) before every mandatory item is done.
- Don't copy templates or other people's projects (assessment rule: work must be original and explainable).
- Don't weaken a rule in §4 to make something easier. Ask the owner instead.

## 10. Helpful skills (use if your agent supports them)

the current Gemini API docs for Gemma (when writing/changing AI code — verify the `@google/genai` request fields and the model id; they are deliberately not pinned in the docs), `logging-best-practices` (wide events), `api-security-best-practices`, `vercel-react-best-practices`, and `frontend-design` / `ui-ux-pro-max` (UI polish — but [`07-ui-design.md`](./docs/07-ui-design.md) wins on any conflict).

## 11. AI-assistant disclosure

The assessment requires disclosing AI coding assistants. Keep the disclosure section in `README.md` accurate (tool names + what they were used for). The owner is responsible for being able to explain all generated code — prefer simple, readable solutions over clever ones.
