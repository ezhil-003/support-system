# 12 — Testing & quality

## 1. Tooling

- **Vitest 5** via the root `vitest.config.ts` (one _project_ per workspace: `env`, `contracts`, `result`, `logger`, `db`, `support-api`, `support-panel`). Run `pnpm test` (all) or `pnpm vitest run --project support-api`.
- **Oxlint** (`pnpm lint`), **Oxfmt** (`pnpm format` / `format:check`). TypeScript strictness is enforced by `pnpm build` (`tsc`), so a green build = type-safe.
- The panel's Vitest project runs in a **node** environment (no DOM). Component tests would need `jsdom` + Testing Library (optional).
- No supertest installed: exercise the API with `startServer({ port: 0, registerProcessHandlers: false, exitOnShutdown: false })` (exported from `src/server.ts`) and the global `fetch`, or call `createApp()` and listen on port 0 yourself. Always `await shutdown('test')` in `afterAll`.

## 2. Test pyramid for this project

| Level                             | What                                                                                                                                                                                                                                  | Where                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Unit                              | Zod schemas (register, ticket, message, query), `unwrapOrThrow`, pagination meta, priority rank, enum label maps, redirect sanitiser, API client parsing, AI output validators, retrieval term extraction, prompt builders (snapshot) | next to the code (`*.test.ts`)                  |
| Integration (API + real Postgres) | auth flow, ticket CRUD, RBAC/ownership, messages side-effects, stats, filters/pagination, attachments, error shapes                                                                                                                   | `apps/support-api/src/**/*.integration.test.ts` |
| AI (fake provider)                | classification/draft/chat logic, retries, failure mapping, grounding guard                                                                                                                                                            | `apps/support-api/src/ai/*.test.ts`             |
| Manual E2E                        | full browser walk-through + screenshots                                                                                                                                                                                               | see §5                                          |

## 3. Must-have tests (map to requirements)

**Security / authorization (SEC-2/3/4, BE-X6/X7)** — highest priority

- Table-driven: for every protected route, call with no token → 401; invalid token → 401; expired token → 401.
- Role gates: customer → agent-only route → 403; agent → `POST /tickets` → 403.
- Ownership: customer B vs customer A's ticket on `GET`, `PUT`, `DELETE`, `POST messages`, attachment download → 404 and **no data in the body**.
- Customer ticket detail response contains no `isInternal:true` messages, no `aiAnalysis`, no agent-only fields.
- Register cannot create an agent (`role` key → 400, user not created).
- Responses never contain `password`, `passwordHash`, or `JWT_SECRET`.

**Auth (BE-A1..A3, FE-A5)**: register OK/409/400; login OK/401 identical for unknown email & wrong password; profile returns user; password stored hashed (`password_hash` starts with `$2`); email case-insensitive.

**Tickets (BE-T1..T6)**: create (defaults, validation, attachment OK/oversize/bad type → no row, no file); list (customer scope, agent scope, each filter, search, sort, pagination meta, out-of-range page); detail; update per-role matrix; delete rules; stats counts; messages rules (internal, reopen, first response, auto-assign). See [`09-business-logic.md`](./09-business-logic.md) §9.

**AI (BE-I1..I3, AI-A..D)**: with fake provider — valid function-call output, text-JSON fallback parse, invalid → retry → ok, invalid×2 → 502, provider 429 → 429 envelope, timeout → 502; customer-mode classification returns only 2 fields; draft excludes internal notes (assert prompt content); **chat: evidence not in the cited article → retry → fallback; unknown sourceIds dropped; empty bundle → provider never called**; AI failure during ticket creation → 201 and no analysis row. Knowledge loader/strategy/`kb:sync` tests: [`15-knowledge-okf.md`](./15-knowledge-okf.md) §11.

**Races and transactions** (real PostgreSQL): the same `Idempotency-Key` sent twice at once creates one ticket and replays it; a failed write leaves no key behind; two agents updating from the same version → one `200`, one `409`; two workers never get the same AI job; an edit during a run gets its own run; an older analysis never replaces a newer one.

**Prompts**: `prompts/docs.test.ts` compares [`08-ai-integration.md`](./08-ai-integration.md) with the prompts in the code.

**Error handling**: matrix in [`10-error-handling.md`](./10-error-handling.md) §8.

**Frontend (unit)**: `api()` envelope/ApiError/401 handling with mocked fetch; when a retry keeps or changes its key; search params from a broken URL; optimistic patch; schema validation messages; `redirect` param sanitiser; label maps are exhaustive for every enum value (type-level `satisfies Record<…>`).

## 4. Test data & isolation

- Separate DB (`support_system_test`), migrations applied once in a global setup; truncate `ticket_ai_analyses, ticket_attachments, messages, tickets, users, knowledge_base RESTART IDENTITY CASCADE` between tests (or wrap each test in unique data).
- Factories (`test/factories.ts`): `createUser({ role })`, `createTicket({ customerId })`, `loginAs(user) → token` (sign with the test `JWT_SECRET`; use `BCRYPT_ROUNDS=4` so hashing is fast).
- Environment for tests: set `NODE_ENV=test`, `JWT_SECRET` (≥32 chars), `AI_ENABLED=false` or inject the fake provider; never call the real AI API in tests; never require network.
- Upload tests inject `InMemoryBlobStorage` (no disk writes, no live Vercel Blob network calls) and verify both direct client-upload token + JSON creation and in-memory multipart upload + deletion cleanup.

## 5. Manual QA script (before screenshots / submission)

1. Register customer (all validation messages; duplicate email).
2. Log in/out; confirm protected routes redirect; token cleared on logout; back button doesn't reveal data.
3. Customer: create ticket with and without attachment; see list/status/priority; open detail; send follow-up.
4. Open chatbot: ask the four PDF questions + one out-of-scope question.
5. Agent (second browser/incognito): dashboard counts; search; filters; open ticket; see AI analysis; assign; change status; internal note; draft reply with AI → edit → send.
6. Back as customer: sees agent reply, **not** the internal note; status/priority updated.
7. Second customer cannot open the first customer's ticket URL (not-found screen).
8. Kill the AI key (`AI_ENABLED=false`): ticket creation still works; AI buttons show friendly errors.
9. Resize to 360/768/1280.
10. `curl` a few failure cases (bad token, malformed JSON) and confirm no sensitive info in bodies.

## 6. Quality gates (all must pass before "done")

```bash
pnpm lint && pnpm format:check && pnpm test && pnpm build
```

Plus: no `console.*`, no `any`, no TODO left without an owner note, no secrets in the diff (`git diff | grep -iE 'sk-|api[_-]?key|secret'`), `pnpm audit --prod` reviewed.

## 7. Definition of done (per task)

- [ ] Behaviour matches the docs (or the docs were updated).
- [ ] Authorization rules enforced server-side with tests.
- [ ] Validation + error cases handled with proper codes.
- [ ] Loading/empty/error states exist in the UI.
- [ ] Quality gates pass.
- [ ] Requirement checkbox(es) in [`00-requirements.md`](./00-requirements.md) ticked.
