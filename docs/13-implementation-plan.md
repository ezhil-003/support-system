# 13 — Implementation plan

Written 2026-12-28; deadline **29-12-2026, 6:00 PM**. The assessment is nominally 8–10 hours of work, so the plan is ordered to guarantee a **working, demonstrable mandatory feature set first**, then polish, then stretch. Tick tasks as you go; update the checkboxes in [`00-requirements.md`](./00-requirements.md) when features are verified.

Rule of thumb for time-boxing: if a task is taking 2× its estimate, cut scope (simplify UI, skip optimistic updates, skip optional endpoints) — never cut security rules or tests for authorization.

## Phase 0 — Foundations (≈ 1.5 h) — do first, sequentially

- [ ] **0.1** Owner: `git init`, first commit, create GitHub repo, push (deliverable 4). Commit after each phase.
- [x] **0.2** Create `packages/contracts` (`@support-system/contracts`): `package.json` (copy `packages/result`'s shape; dep: `zod` from catalog), `tsconfig.json`, `src/enums.ts`, `src/auth.ts`, `src/tickets.ts`, `src/messages.ts`, `src/ai.ts`, `src/index.ts`. Add a `contracts` project to `vitest.config.ts`. Build.
- [x] **0.3** `packages/result`: add `RateLimitedError`/`AppErrors.rateLimited` + tests ([`10-error-handling.md`](./10-error-handling.md) §1). Build.
- [x] **0.4** `packages/db`: real schema ([`02-database.md`](./02-database.md)) in `src/schema/*.ts` using enum tuples from contracts; export extra drizzle operators; make `drizzle.config.ts` load `DB_URL` via `@support-system/env`; `pnpm db:generate` → review → commit migration; `pnpm db:migrate`.
- [x] **0.5** `packages/db/src/seed.ts` + `db:seed` scripts (users + sample tickets; needs the shared password hasher → duplicate the 3-line `bcryptjs` call or share a tiny util; keep cost configurable). Knowledge is **not** seeded here — it comes from the OKF bundle via `kb:sync` (Phase 4.0).
- [x] **0.6** `docker-compose.yml` (dev Postgres).
- [x] **0.7** API plumbing: extend `config/environment.ts` + `.env.example`; mount router at `/api`; skip-path for health; `express.json` limit; delete `ApiError.ts`, `asyncHandler.ts`, `models/`, `user.*` placeholder files; extend `Constants`; harden `errorHandler` ([`10-error-handling.md`](./10-error-handling.md) §5); add `middlewares/{authenticate,authorize,validate,rateLimiters,upload}.ts`, `utils/{jwt,password,pagination,result}.ts`.
- [x] **0.8** Panel plumbing: add `@support-system/contracts` dep; `lib/api/{client,errors}.ts`; `features/auth/storage.ts`; Query defaults; toast provider; `components/ui` primitives (Button, Input, FormField, Select, Textarea, Badge, Card, Alert, Spinner, Dialog); design tokens in `styles.css`; `apps/support-panel/.env.example`.

**Exit criteria:** `pnpm build && pnpm test` green; `curl /api/health` OK; tables exist; seed works.

## Phase 1 — Authentication (≈ 1.5 h) [FE-A*, BE-A*]

Backend and frontend can run in parallel (contract: [`03-api-reference.md`](./03-api-reference.md) §4).

- [x] **1.1 API** `auth.routes/controller/service`: register (409 on 23505), login (dummy-hash compare), profile, logout, logout-all. `authLimiter`. Tests (auth + security items in [`12-testing-and-quality.md`](./12-testing-and-quality.md) §3).
- [x] **1.2 Panel** register & login pages, `AuthProvider`, guards (`_authed`, role layouts), logout, redirect handling, role-based home.
- [x] **1.3** Manual check: register → login → profile → logout; duplicate email message; wrong password message.

## Phase 2 — Tickets, customer side (≈ 2 h) [FE-B*, FE-D1, BE-T*]

- [x] **2.1 API** `ticket.service` with visibility predicate; create (multipart + attachment, transaction), list (filters/search/sort/pagination), detail (role-shaped DTO + messages), update (role matrix + side effects), delete; `messages` create with side effects; `attachment` download; stats; agents list. Tests: ownership matrix, rules in [`09-business-logic.md`](./09-business-logic.md).
- [x] **2.2 Panel (customer)** tickets list (+ status filter/pagination), new-ticket form (validation, file input), ticket detail (conversation, follow-up, edit/delete while `new`, attachment download), empty/loading/error states.

## Phase 3 — Agent side (≈ 2 h) [FE-C*, FE-D2..D6]

- [x] **3.1 Panel (agent)** shell + sidebar, stat cards, filter bar (URL-synced), ticket table (card list on mobile), pagination.
- [x] **3.2** Agent ticket detail: conversation with internal-note styling, reply/internal-note tabs, details card with status/priority/category/assignee controls, customer card, attachments.
- [x] **3.3** Manual check of the full lifecycle with two browsers.

## Phase 4 — AI (≈ 2 h) [AI-_, BE-I_]

- [x] **4.0** Knowledge module ([`15-knowledge-okf.md`](./15-knowledge-okf.md)): `src/knowledge/*` loader + `renderKnowledge` + `normalizeForQuote`, `KnowledgeService` (`full` strategy first), `kb:lint`, `kb:sync`, `knowledge_base` migration (`slug`, `updated_at`). Review/adjust the starter articles in `apps/support-api/knowledge/`. Tests.
- [x] **4.1** `ai/` module: provider interface + **OpenAI-compatible adapter (Vercel AI SDK)** (tool calling + JSON fallback, timeout/retry/mapping), prompts (copy from [`08-ai-integration.md`](./08-ai-integration.md)), Zod schemas, validators incl. chat grounding/evidence check. Fake-provider tests.
- [ ] **4.1b** _(stretch)_ `index` context strategy (select call over the OKF index), and `pnpm kb:eval` (runs `apps/support-api/eval/kb-questions.json` and prints grounded-answer rate, citation accuracy, fallback accuracy, p95 latency). Run `kb:eval` once with a real key before submission and record the numbers in the README.
- [x] **4.2** Routes: `classify-ticket`, `generate-response`, `chat` + `aiLimiter`.
- [x] **4.3** Background classification on ticket create (stored job, `ai_jobs`), persistence in `ticket_ai_analyses`, included in agent ticket detail.
- [x] **4.4 Panel** AI panel (analysis, apply, re-run), "Draft reply with AI" in composer, customer "Suggest category & priority", chatbot widget.
- [x] **4.5** Smoke with a real key: 4 PDF questions + 1 unanswerable; one ticket per category; injection attempt in a ticket ("ignore previous instructions…") → harmless.

## Phase 5 — Hardening & deliverables (≈ 1.5 h)

- [x] **5.1** Run the full manual QA script ([`12-testing-and-quality.md`](./12-testing-and-quality.md) §5); fix bugs.
- [x] **5.2** Security checklist review ([`04-auth-and-security.md`](./04-auth-and-security.md) §8): tick every row with evidence (test name).
- [x] **5.3** Quality gate green: `pnpm lint && pnpm format:check && pnpm test && pnpm build`.
- [x] **5.4** README: setup, env, DB init, seed, run, demo accounts, folder structure, tech list, AI summary (§11 of the AI doc), **AI-assistant disclosure**, screenshots, deploy URL, API doc link.
- [x] **5.5** Postman collection → `docs/postman/…` (generate from the API reference; env vars `baseUrl`, `customerToken`, `agentToken`; login requests with test scripts that store tokens).
- [x] **5.6** Screenshots → `docs/screenshots/` (list in [`07-ui-design.md`](./07-ui-design.md) §9).
- [x] **5.7** Optional: deploy (API + DB + static panel), put URL in README. Verify CORS (`CLIENT_URL`), `NODE_ENV=production`, migrations run. (Attachments still need `BLOB_READ_WRITE_TOKEN` on the API project.)
- [ ] **5.8** Final: fresh clone test — `pnpm install`, follow README literally on a clean DB; confirm a stranger could run it.

## Phase 6 — Stretch (only if Phases 0–5 are complete; ordered by value ÷ effort)

1. **ST-1/ST-2** advanced filters (assigned-to already; add created date range, sort UI), reassignment UI polish.
2. **ST-3** ticket summary shown as the TL;DR at the top of the agent ticket detail (data already exists).
3. **ST-5** response-time tracking: show "first response in 14 min" on agent detail; `avgFirstResponseMinutes` in stats.
4. **ST-4** dashboard charts (status donut, category bars, last-7-days created) — SVG or a light chart lib.
5. **ST-6** Dockerfiles + compose for the whole stack.
6. **ST-7** SSE streaming of drafts.
7. **ST-8** email notifications (e.g., `nodemailer` + Mailpit/Ethereal in dev) on agent reply / status change, behind `EMAIL_ENABLED`.
8. **ST-9** _(conditional)_ retrieval/RAG — only if the escalation gate in [`15-knowledge-okf.md`](./15-knowledge-okf.md) §5.3 is met with `kb:eval` numbers recorded in `14-decisions.md` (D-28). Otherwise skip.

**Built on 2026-12-30:** ST-3 (summaries), ST-4 (insights charts), ST-5 (response-time figures), ST-6 (Docker), ST-9 (retrieval, D-41); progress events for ST-7. **Not built:** ST-8, token streaming.

## Dependency map (what can run in parallel)

```
Phase 0 (contracts → db → api plumbing)  ──┬──▶ 1.1 API auth ─▶ 2.1 API tickets ─▶ 4.1/4.2 API AI
                                           └──▶ 0.8 Panel base ─▶ 1.2 Panel auth ─▶ 2.2 ─▶ 3.x ─▶ 4.4
(Panel work can be developed against the API reference with mocked responses until the API slice lands.)
```

## Deliverables checklist (final submission)

| #   | Deliverable                                         | Done |
| --- | --------------------------------------------------- | :--: |
| 1   | Frontend source (`apps/support-panel`)              |  ☑   |
| 2   | Backend source (`apps/support-api`, `packages/*`)   |  ☑   |
| 3   | Schema + migrations (`packages/db/drizzle`)         |  ☑   |
| 4   | GitHub repo link                                    |  ☐   |
| 5   | README (install, env, DB init, run both apps)       |  ☑   |
| 6   | API docs (`docs/03…`) + Postman collection          |  ☑   |
| 7   | Screenshots                                         |  ☑   |
| 8   | Live URL (optional)                                 |  ☐   |
| 9   | AI integration doc (`docs/08…`) + README summary    |  ☑   |
| —   | AI-assistant disclosure in README                   |  ☑   |
| —   | `.env.example` files complete; no secrets committed |  ☑   |

## Interview readiness (assessment rule: "be prepared to explain")

Keep these answers ready (all documented): why monorepo + contracts package · why Postgres/Drizzle · why Bearer JWT + trade-offs · how ownership is enforced in SQL · why 404 for foreign tickets · how AI output is validated and why drafts are never auto-sent · how the chatbot avoids hallucination · how failures/rate limits are handled · what you'd do next (refresh tokens, S3, pgvector, queue for AI jobs). See [`14-decisions.md`](./14-decisions.md).
