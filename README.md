# support-system — AI-Powered Customer Support Portal

Customers raise and track support tickets; support agents triage, assign, reply, write internal notes, and resolve them. AI (**NVIDIA Nemotron 3.5 Lightning** through any OpenAI-compatible API) classifies tickets, drafts replies **for human review** (never auto-sent), and powers a help chatbot that answers only from an **Open Knowledge Format (OKF v0.2)** bundle of Markdown articles placed directly in the model's context.

- **API reference:** [`docs/03-api-reference.md`](./docs/03-api-reference.md)
- **Postman collection:** [`docs/postman/support-portal.postman_collection.json`](./docs/postman/support-portal.postman_collection.json) (+ [`local.postman_environment.json`](./docs/postman/local.postman_environment.json))
- **AI integration & prompts:** [`docs/08-ai-integration.md`](./docs/08-ai-integration.md) · **OKF knowledge design:** [`docs/15-knowledge-okf.md`](./docs/15-knowledge-okf.md)

## Prerequisites

- **Node.js 24+**
- **pnpm 12** (`corepack enable`)
- **PostgreSQL 15+** (local Postgres or `docker compose up -d`)
- **AI API key** (`MODEL_API_KEY`, free from [build.nvidia.com](https://build.nvidia.com)) — optional for non-AI flows; required for classification, draft replies, and chatbot answers. Any OpenAI-compatible host works (see `.env.example`)

## Quick Start

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Start Postgres (or point DB_URL at your existing PostgreSQL instance)
docker compose up -d

# 3. Configure the single root .env file
cp .env.example .env
# Edit .env: set DB_URL, a 32+ char JWT_SECRET (e.g. `openssl rand -base64 48`),
# and optionally MODEL_API_KEY.

# 4. Build shared packages (apps consume packages/*/dist)
pnpm build:packages

# 5. Apply migrations, seed demo accounts/tickets, and sync the OKF knowledge bundle
pnpm db:migrate
pnpm db:seed
pnpm kb:lint && pnpm kb:sync

# 6. Run both API (:4000) and Panel (:3000)
pnpm dev
```

Verify health: `curl http://localhost:4000/api/health`

### Demo Accounts (Development Only)

Created idempotently by `pnpm db:seed` (refuses to run when `NODE_ENV=production`):

| Role          | Email                                       | Password        |
| ------------- | ------------------------------------------- | --------------- |
| Support Agent | `agent1@support.test` ("Alex Agent")        | `Passw0rd!demo` |
| Support Agent | `agent2@support.test` ("Sam Support")       | `Passw0rd!demo` |
| Customer      | `customer1@support.test` ("Chris Customer") | `Passw0rd!demo` |
| Customer      | `customer2@support.test` ("Jamie Customer") | `Passw0rd!demo` |

## AI Integration Summary

> **AI integration.** The portal uses **NVIDIA Nemotron 3.5 Lightning** (`nvidia/nemotron-3.5-lightning-30b-a3b`) through NVIDIA's OpenAI-compatible API, called with the **Vercel AI SDK** behind a provider-agnostic `AiProvider` interface (host and model change in `.env` alone), for three features: (1) **ticket triage** — category, priority, summary, and suggested resolution (run automatically in the background on ticket creation and on-demand for agents/customers, never overwriting ticket fields without an agent click); (2) **reply drafting for agents** — excludes internal notes in SQL and inserts a plain-text draft into an editable composer so a human always reviews, edits, and sends manually; (3) **help chatbot** — answers only from an **Open Knowledge Format (OKF v0.2)** Markdown bundle (`apps/support-api/knowledge/`) placed directly in the model's context (`full` strategy, with an `index` progressive-disclosure fallback over `KB_CONTEXT_BUDGET_TOKENS`). Chatbot answers are verified deterministically in code (cited article ids must exist in context and quoted evidence must appear verbatim in the cited article), otherwise the bot returns a safe fallback. All model output is Zod-validated; user input is delimited as untrusted data; failures, timeouts, and upstream 429 rate limits are handled gracefully without blocking ticket workflows. Full details and exact prompts: [`docs/08-ai-integration.md`](./docs/08-ai-integration.md) and [`docs/15-knowledge-okf.md`](./docs/15-knowledge-okf.md).

## Security Highlights

- **Passwords:** `bcryptjs` (cost 12) + constant-time dummy hash verification on unknown login emails.
- **DB-Backed Sessions + JWT:** HS256 Bearer JWTs bound to PostgreSQL `sessions` rows (`token_hash = sha256(jti)` verified in constant time); single JOIN query in `authenticate` hydrates `req.user`; real server-side revocation via `POST /api/auth/logout` and `POST /api/auth/logout-all`.
- **RBAC & SQL Ownership Isolation:** `authorize(...)` gates agent-only routes; customer queries enforce `WHERE customer_id = actor.id` in SQL (foreign tickets answer `404`), and internal notes / AI analyses are filtered in SQL.
- **ACID Transactions & Idempotency:** Multi-row updates use PostgreSQL transactions with `FOR UPDATE` row locks; mutating writes support `Idempotency-Key` deduplication via `idempotency_keys`.
- **Request & Response Validation:** Shared Zod schemas (`@support-system/contracts`) validate headers, params, query, strict bodies (blocking mass assignment such as `role`), and outgoing response envelopes.

## Repository Structure

```text
support-system/
├── .env.example              # Single monorepo root environment template
├── docker-compose.yml        # Local PostgreSQL 17 service
├── apps/
│   ├── support-api/          # Express 5 + TypeScript REST API (:4000) + OKF knowledge/
│   └── support-panel/        # Vite + React 19 + TanStack Router/Query + Tailwind v4 (:3000)
├── packages/
│   ├── env/                  # @support-system/env       — centralized root .env t3-env validation
│   ├── contracts/            # @support-system/contracts — shared Zod schemas & enums
│   ├── db/                   # @support-system/db        — Drizzle schema, migrations, seed
│   ├── result/               # @support-system/result    — tagged AppError + Result helpers
│   └── logger/               # @support-system/logger    — Pino + OTel wide-event logging
└── docs/                     # Full specification, API reference, Postman collection
```

## Common Commands

```bash
pnpm dev                 # Run API (:4000) and Panel (:3000) in parallel
pnpm build:packages      # Build shared packages (required after editing packages/*)
pnpm build               # Build packages, then both apps
pnpm lint | lint:fix     # Oxlint
pnpm format | format:check  # Oxfmt
pnpm test                # Run Vitest unit & middleware tests across all workspaces
RUN_DB_INTEGRATION=true pnpm test  # Include live PostgreSQL integration tests
pnpm db:generate         # Generate Drizzle SQL migration from schema changes
pnpm db:migrate          # Apply migrations to DB_URL
pnpm db:seed             # Seed demo users and sample tickets (dev only)
pnpm kb:lint             # Validate OKF knowledge bundle & token budget
pnpm kb:sync             # Upsert active OKF concepts into knowledge_base
```

## Screenshots

| Screen                                                   | Preview                                                                          |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Sign in                                                  | ![Sign in](./docs/screenshots/01-login.png)                                      |
| Create account                                           | ![Create account](./docs/screenshots/02-register.png)                            |
| Customer ticket list                                     | ![Customer ticket list](./docs/screenshots/03-customer-tickets.png)              |
| Customer new ticket form                                 | ![Customer new ticket](./docs/screenshots/04-customer-new-ticket.png)            |
| Customer ticket detail (internal notes hidden)           | ![Customer ticket detail](./docs/screenshots/05-customer-ticket-detail.png)      |
| Support agent dashboard                                  | ![Agent dashboard](./docs/screenshots/06-agent-dashboard.png)                    |
| Support agent ticket detail with AI triage & draft reply | ![Agent ticket detail with AI](./docs/screenshots/07-agent-ticket-detail-ai.png) |
| Customer AI knowledge-base chatbot                       | ![AI help chatbot](./docs/screenshots/08-ai-chatbot.png)                         |

## AI Assistance Disclosure

AI coding assistants were used during development under the repository owner's direction and review:

- **Claude (Sonnet):** initial technical specifications (`docs/`), starter OKF knowledge articles, and frontend UI components.
- **Gemini (Antigravity):** backend architecture implementation (`@support-system/env`, `@support-system/contracts`, `@support-system/db` schema/migrations/seed, Express 5 REST APIs, DB-backed sessions, idempotency, OKF loader, Gemini/Gemma AI integration, frontend AI panels/chatbot, Postman collection, and automated test suites).
- **Claude Code (Claude Sonnet 5.6):** moved the AI integration from the Gemini SDK to the Vercel AI SDK with Nemotron 3.5 Lightning, including its tests and docs, and ran the pre-commit project check.

All generated code has been reviewed, verified against automated quality gates, and is explainable by the repository owner.
