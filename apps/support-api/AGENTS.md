# AGENTS.md — `apps/support-api`

Express 5 + TypeScript REST API for the AI-powered support portal. Read the root [`AGENTS.md`](../../AGENTS.md) first; this file is the backend-specific quick reference.

## Read before coding

| Topic                                                 | Doc                                                                          |
| ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| Endpoint contracts (the interface with the panel)     | [`docs/03-api-reference.md`](../../docs/03-api-reference.md)                 |
| Structure, layering, how to add an endpoint           | [`docs/05-backend-guide.md`](../../docs/05-backend-guide.md)                 |
| JWT, RBAC, ownership rules, security checklist        | [`docs/04-auth-and-security.md`](../../docs/04-auth-and-security.md)         |
| Business rules & permission matrix                    | [`docs/09-business-logic.md`](../../docs/09-business-logic.md)               |
| Tables & migrations                                   | [`docs/02-database.md`](../../docs/02-database.md)                           |
| AI features, prompts, validation                      | [`docs/08-ai-integration.md`](../../docs/08-ai-integration.md)               |
| Errors                                                | [`docs/10-error-handling.md`](../../docs/10-error-handling.md)               |
| Env vars                                              | [`docs/11-environment-and-setup.md`](../../docs/11-environment-and-setup.md) |
| Knowledge bundle (OKF), loader, strategies, authoring | [`docs/15-knowledge-okf.md`](../../docs/15-knowledge-okf.md)                 |

## Layering (strict)

`routes` (middleware chain) → `controllers` (thin, envelope) → `services` (rules, ownership, `Result`) → `@support-system/db`.
AI lives in `src/ai/` and is called only from services.

## Do

- Import with the `.js` suffix and the `@/` alias: `import x from '@/services/ticket.service.js'`.
- Build errors with `AppErrors.*`; services return `Result<T, AppError>`; controllers `unwrapOrThrow(...)`. Express 5 forwards thrown errors — no `try/catch`/`next(err)`/`asyncHandler`.
- Chain `authenticate` → `authorize(...)` → `validate(...)` on every route; keep static routes (`/stats`) before `/:id`.
- Put ownership in the SQL predicate (`customer_id = actor.id` for customers) and return 404 for foreign tickets.
- Validate everything with strict Zod schemas from `@support-system/contracts`.
- Respond with the envelope `{ success, data, meta? }`; shape DTOs per role in one mapper (customers never get internal notes, AI analysis, or other users' emails).
- Enrich the wide event: `appLogger.current().business('ticket', { … })` (ids/counts only).
- Background work is a row in `ai_jobs` written in the caller's transaction, never a loose promise (docs/05 §7).
- Read input with `validated(req, schema)` and the user with `currentUser(req)`; both throw instead of returning `undefined`.
- Creates go through `runOnce(tx, idempotency, work)` inside the transaction that writes.
- Write tests next to the code; use a real Postgres test DB for authorization tests and a fake `AiProvider` for AI tests.

## Don't

- Don't use `console.*`, `any`, `new Error()` for expected failures, hand-written `res.status(...).json(error)`.
- Don't select or return `password_hash` anywhere except login verification.
- Don't accept `role`, `customerId`, `id`, timestamps from clients.
- Don't log request bodies, ticket text, prompts, AI output, tokens.
- Don't read the AI key anywhere except the AI provider adapter's config.
- Don't copy the scaffold's placeholder `user.*` files, `utils/ApiError.ts`, or `asyncHandler` (to be deleted).

## Commands

```bash
pnpm --filter support-api dev        # tsx watch, :4000
pnpm --filter support-api build      # tsc + tsc-alias
pnpm --filter support-api start      # node dist/server.js
pnpm vitest run --project support-api
```

After editing `packages/*`: `pnpm build:packages`.

## Files to be aware of

- `src/app.ts` — middleware order; `createApp()` is reusable in tests. Router mounts at `/api`.
- `src/server.ts` — `startServer({ port, registerProcessHandlers, exitOnShutdown, databaseUrl })` for tests; graceful shutdown; process-level handlers.
- `src/config/environment.ts` — the only place that reads `process.env`.
- `src/utils/db.ts` — `database` singleton (`query`, `tx`, `health`); `src/utils/logger.ts` — `appLogger`.
- `knowledge/` — the **OKF v0.2 knowledge bundle** (Markdown + YAML frontmatter). Edit articles here, run `pnpm kb:lint`; article text is served from memory, the DB holds only a search index. The `type` decides who sees it (docs/15 §3.1). The whole bundle is sent while it fits, then hybrid retrieval (D-41); compare with `pnpm kb:eval` on `eval/kb-questions.json`.
- `src/retrieval/` — embedder, chunker, indexer and hybrid search; `src/ai/tools/` — the read-only tools the model may call.
- `src/utils/storage.ts` — Vercel Blob storage adapter (`@vercel/blob`, `BlobStorage` interface + `InMemoryBlobStorage` in tests). No local disk writes or `multer`.
- AI = Nemotron 3.5 Lightning via an OpenAI-compatible API and the Vercel AI SDK (`src/ai/openai-compatible.provider.ts`); keep outputs Zod-validated and chat answers grounded (cited ids + verbatim evidence).
