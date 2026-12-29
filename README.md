# support-system — AI-Powered Customer Support Portal

The help desk for **PulseHook**, a fictional subscription service that delivers an application's events as webhooks (retries and delivery logs included). Customers come here about billing, their account or failed deliveries.

Customers raise and track support tickets; support agents triage, assign, reply, write internal notes, and resolve them. AI (**NVIDIA Nemotron 3.5 Lightning** through any OpenAI-compatible API) classifies tickets, drafts replies **for human review** (never auto-sent), and powers a help chatbot that answers only from an **Open Knowledge Format (OKF v0.2)** bundle of Markdown articles, with **hybrid retrieval** (pgvector + full-text) once the bundle outgrows the prompt. Agents also get ticket summaries, similar resolved tickets, assignee suggestions and an insights page.

## Live Demo

|            |                                                                                        |
| ---------- | -------------------------------------------------------------------------------------- |
| Portal     | <https://project-hwxci.vercel.app> ([sign in](https://project-hwxci.vercel.app/login)) |
| API health | <https://project-us7eb.vercel.app/api/health>                                          |

Sign in with any of these. The same accounts exist locally after `pnpm db:seed`.

| Role          | Email                    | Name           | Password        | Sees                                  |
| ------------- | ------------------------ | -------------- | --------------- | ------------------------------------- |
| Support Agent | `agent1@support.test`    | Alex Agent     | `Passw0rd!demo` | All tickets, internal notes, insights |
| Support Agent | `agent2@support.test`    | Sam Support    | `Passw0rd!demo` | All tickets, internal notes, insights |
| Customer      | `customer1@support.test` | Chris Customer | `Passw0rd!demo` | Own tickets only, help chatbot        |
| Customer      | `customer2@support.test` | Jamie Customer | `Passw0rd!demo` | Own tickets only, help chatbot        |

These are public demo accounts on made-up data, so other visitors can change what you see.

Things to try: as a customer, ask the chatbot "How do webhook retries work?". As an agent, open the "Duplicate charge on March invoice" ticket, request a draft reply and read the internal note; then sign in as `customer1` and check the note is gone.

File attachments work on the live demo and are kept in a private Vercel Blob store: a file is only served through the API, to someone allowed to see the ticket.

## Documentation

- **API reference:** [`docs/03-api-reference.md`](./docs/03-api-reference.md)
- **Postman collection:** [`docs/postman/support-portal.postman_collection.json`](./docs/postman/support-portal.postman_collection.json) (+ [`local.postman_environment.json`](./docs/postman/local.postman_environment.json))
- **AI integration & prompts:** [`docs/08-ai-integration.md`](./docs/08-ai-integration.md) · **OKF knowledge design:** [`docs/15-knowledge-okf.md`](./docs/15-knowledge-okf.md)

## Prerequisites

- **Node.js 24+**
- **pnpm 12** (`corepack enable`)
- **PostgreSQL 15+ with pgvector** (Postgres.app includes it, or `docker compose up -d db`)
- **AI API key** (`MODEL_API_KEY`, free from [build.nvidia.com](https://build.nvidia.com)) — optional for non-AI flows; required for classification, draft replies, and chatbot answers. Any OpenAI-compatible host works (see `.env.example`)

## Quick Start

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Start Postgres (or point DB_URL at your existing PostgreSQL instance)
docker compose up -d db

# 3. Configure the single root .env file
cp .env.example .env
# Edit .env: set DB_URL, a 32+ char JWT_SECRET (e.g. `openssl rand -base64 48`),
# and optionally MODEL_API_KEY.

# 4. Build shared packages (apps consume packages/*/dist)
pnpm build:packages

# 5. Apply migrations, seed demo accounts/tickets, and sync the OKF knowledge bundle
pnpm db:migrate
pnpm db:seed
pnpm kb:lint && pnpm kb:sync && pnpm kb:index

# 6. Run both API (:4000) and Panel (:3000)
pnpm dev
```

Verify health: `curl http://localhost:4000/api/health`

To run the whole application in containers instead: `docker compose --profile app up --build`, then `docker compose --profile app run --rm --no-deps migrate pnpm db:seed` for the demo accounts ([setup guide §6](./docs/11-environment-and-setup.md)).

### Demo Accounts

`pnpm db:seed` creates the four accounts listed under [Live Demo](#live-demo), with six sample tickets. It is safe to run twice, and refuses to run when `NODE_ENV=production`.

## AI Integration Summary

> **AI integration.** The portal uses **NVIDIA Nemotron 3.5 Lightning** (`nvidia/nemotron-3.5-lightning-30b-a3b`) through NVIDIA's OpenAI-compatible API, called with the **Vercel AI SDK** behind a provider-agnostic `AiProvider` interface (host and model change in `.env` alone), for three features: (1) **ticket triage** — category, priority, summary, and suggested resolution (run automatically from a stored job on ticket creation and on-demand for agents/customers, never overwriting ticket fields without an agent click); (2) **reply drafting for agents** — excludes internal notes in SQL and inserts a plain-text draft into an editable composer so a human always reviews, edits, and sends manually; (3) **help chatbot** — answers from an **Open Knowledge Format (OKF v0.2)** Markdown bundle (`apps/support-api/knowledge/`) and, for a customer, from read-only lookups of their own tickets. The bundle is placed directly in the model's context while it fits `KB_CONTEXT_BUDGET_TOKENS`; above that, hybrid retrieval picks the articles. The model has a few read-only tools and loads internal skills and policies only when drafting needs them; tokens are saved by routing in code, caching verified answers, incremental summaries and a per-user daily budget. Chatbot answers are verified deterministically in code (quoted evidence must appear verbatim in the cited article, tickets must really have been looked up, and every number must occur in a source), otherwise the bot returns a safe fallback. All model output is Zod-validated; user input is delimited as untrusted data; failures, timeouts, and upstream 429 rate limits are handled gracefully without blocking ticket workflows. Full details and exact prompts: [`docs/08-ai-integration.md`](./docs/08-ai-integration.md) and [`docs/15-knowledge-okf.md`](./docs/15-knowledge-okf.md).

## Security Highlights

- **Passwords:** `bcryptjs` (cost 12) + constant-time dummy hash verification on unknown login emails.
- **DB-Backed Sessions + JWT:** HS256 Bearer JWTs bound to PostgreSQL `sessions` rows (`token_hash = sha256(jti)` verified in constant time); single JOIN query in `authenticate` hydrates `req.user`; real server-side revocation via `POST /api/auth/logout` and `POST /api/auth/logout-all`.
- **RBAC & SQL Ownership Isolation:** `authorize(...)` gates agent-only routes; customer queries enforce `WHERE customer_id = actor.id` in SQL (foreign tickets answer `404`), and internal notes / AI analyses are filtered in SQL.
- **ACID Transactions & Idempotency:** Multi-row updates use PostgreSQL transactions with `FOR UPDATE` row locks; creates support an `Idempotency-Key` that commits in the same transaction as the write; agent updates carry the ticket version, so a stale one is refused (`409`) instead of overwriting a colleague.
- **Request & Response Validation:** Shared Zod schemas (`@support-system/contracts`) validate headers, params, query, strict bodies (blocking mass assignment such as `role`), and outgoing response envelopes.

## Repository Structure

```text
support-system/
├── .env.example              # Single monorepo root environment template
├── .github/workflows/        # GitHub Actions CI & prebuilt Vercel deployment pipeline
├── docker-compose.yml        # PostgreSQL 17 + pgvector; `--profile app` runs everything
├── Dockerfile                # api, migrate and web images
├── apps/
│   ├── support-api/          # Express 5 + TypeScript REST API (:4000) + OKF knowledge/ + Vercel entry
│   └── support-panel/        # Vite + React 19 + TanStack Router/Query + Tailwind v4 (:3000)
├── packages/
│   ├── env/                  # @support-system/env       — centralized root .env t3-env validation
│   ├── contracts/            # @support-system/contracts — shared Zod schemas & enums
│   ├── db/                   # @support-system/db        — Drizzle schema, migrations, seed
│   ├── result/               # @support-system/result    — tagged AppError + Result helpers
│   └── logger/               # @support-system/logger    — Pino + OTel wide-event logging
└── docs/                     # Full specification, API reference, Postman collection
```

## CI/CD (GitHub Actions → Vercel)

[`.github/workflows/ci-cd.yml`](./.github/workflows/ci-cd.yml) runs lint, format, OKF knowledge validation, tests, and builds on GitHub Actions, then builds and deploys prebuilt artifacts (`vercel build` + `vercel deploy --prebuilt`) to two Vercel projects (`support-api` and `support-panel`)—Preview on PRs and Production (with optional `db:migrate` + `kb:sync`) on pushes to `main`. See [`docs/11-environment-and-setup.md` §7.1](./docs/11-environment-and-setup.md#71-cicd-with-github-actions--vercel-two-projects) for required GitHub secrets and Vercel project settings.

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
pnpm kb:index            # Build the search index
pnpm kb:eval             # Compare knowledge strategies on the golden questions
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
- **Claude Code (Claude Opus 5.6):** full code review and the fixes that followed (transactional idempotency, stored AI jobs, ticket versions, indexes, logging, prompts and read-only chat lookups, router/Suspense data loading, landing page).
- **Claude Code (Claude Sonnet 5.6):** hybrid retrieval, internal skills and policies, model tools, ticket summaries, token accounting, progress events, insights page, evaluation script, Docker setup, and their tests and docs.

All generated code has been reviewed, verified against automated quality gates, and is explainable by the repository owner.
