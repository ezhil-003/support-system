# 01 — Architecture

## 1. System overview

```
┌──────────────────────────┐        HTTPS / JSON (REST)        ┌─────────────────────────────┐
│  support-panel (SPA)     │  Authorization: Bearer <JWT>      │  support-api (Express 5)    │
│  React 19, TanStack      │ ────────────────────────────────▶ │  /api/*                     │
│  Router + Query, Tailwind│ ◀──────────────────────────────── │                             │
│  :3000                   │   { success, data | error }       │  :4000                      │
└──────────────────────────┘                                   └──────┬───────────────┬──────┘
                                                                      │               │
                                                       Drizzle / pg   │               │  HTTPS (server-side only)
                                                                      ▼               ▼
                                                           ┌────────────────┐  ┌───────────────────┐
                                                           │  PostgreSQL    │  │  AI provider API  │
                                                           │  users,tickets │  │  (OpenAI-compat.)│
                                                           │  messages,kb…  │  └───────────────────┘
                                                           └────────────────┘
                                                           ┌────────────────┐
                                                           │ Vercel Blob    │  attachments (private store)
                                                           └────────────────┘
```

Key properties:

- The browser **never** talks to the AI provider or the DB. The AI key exists only in the API process.
- The panel is a static SPA; the API is a stateless Node process (DB-backed sessions, Vercel Blob attachments) → serverless/Vercel-ready and horizontally scalable.

## 2. Monorepo layout and dependency graph

```
                 @support-system/contracts (new)   zod only: enums + request/response schemas
                    ▲            ▲           ▲
                    │            │           │
 support-panel ─────┘   @support-system/db ──┘          (db uses enum tuples for pgEnum)
                              ▲  │
 support-api ─────────────────┘  └──▶ @support-system/result  (AppError, Result)
     │                                       ▲
     └──▶ @support-system/logger ────────────┘
```

- Apps consume packages through their **built `dist/`** (`exports` in each `package.json`). After editing a package run `pnpm build:packages` (or `tsc --watch` in that package). Forgetting this is the #1 "my change doesn't show up" cause.
- `support-panel` imports `@support-system/contracts` only (never `db`, `logger`, or `result` — they are Node-only).
- Build order is topological (`pnpm --filter "./packages/*" build`).

## 3. Backend architecture (support-api)

Layered, request-scoped. One direction of dependency: **routes → controllers → services → db**.

```
HTTP request
  │
  ├─ shuttingDown gate (503 while draining)
  ├─ appLogger.middleware()            wide event begins (request id, method, path…)
  ├─ helmet, compression, rate-limit   global limiter (+ stricter per-route limiters)
  ├─ cors (origin = CLIENT_URL)        Authorization header allowed
  ├─ express.json / urlencoded
  │
  ├─ /api router
  │     ├─ route-level middleware: authenticate → authorize(roles) → validate(zod) [→ upload]
  │     ├─ controller      parse validated input → call service → shape envelope
  │     └─ service         business rules, authorization-by-ownership, DB via database.query()/tx(),
  │                        AI via AiService (provider abstraction)
  │
  ├─ notFoundHandler → AppErrors.notFound
  └─ errorHandler    → maps any error → { success:false, error:{code,message,details?} }, enriches wide event
                         │
wide event emitted once on response finish (status, duration, user, business context, error)
```

Responsibilities:

| Layer                | Does                                                                                         | Does NOT                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `routes/`            | Map method+path → middleware chain → controller                                              | Contain logic                                                              |
| `middlewares/`       | `authenticate`, `authorize`, `validate`, `upload`, rate limiters, error/404 handlers         | Query the DB for business data (except loading the user in `authenticate`) |
| `controllers/`       | Read validated `req.body/params/query`, call one service function, send the envelope         | Business rules, SQL                                                        |
| `services/`          | All business rules, ownership checks, transactions, orchestration, return `Result`           | Touch `req`/`res`                                                          |
| `ai/`, `knowledge/`  | Provider interface, prompts, output schemas, retries; OKF bundle loader + context strategies | Persist data (the service does)                                            |
| `@support-system/db` | Schema, pool, `query()`/`tx()` returning `Result`, migrations                                | Business rules                                                             |

Full conventions: [`05-backend-guide.md`](./05-backend-guide.md).

## 4. Frontend architecture (support-panel)

```
main.tsx → RouterProvider (TanStack Router, file-based routes)
              ├─ context: { queryClient, auth }
              ├─ __root.tsx                 global providers (Toast), error/notFound components
              ├─ /login, /register          public (redirect away if already signed in)
              ├─ _authed.tsx                guard: token present? profile loads? else → /login
              │    ├─ customer.tsx          guard: role === 'customer' else → /agent
              │    │    └─ customer/…       dashboard, new ticket, ticket detail (+ chatbot widget)
              │    └─ agent.tsx             guard: role === 'agent' else → /customer
              │         └─ agent/…          dashboard (stats + table), ticket detail (+ AI panel)
              └─ /                          redirect by role
Server state  → TanStack Query (keys per feature)         Client state → local component state
Auth state    → token in storage + `['auth','profile']` query + React context
HTTP          → one fetch wrapper (`lib/api/client.ts`): base URL, Bearer header, envelope parsing, ApiError
```

Full conventions: [`06-frontend-guide.md`](./06-frontend-guide.md); visuals: [`07-ui-design.md`](./07-ui-design.md).

## 5. Key flows

### 5.1 Register → login → authenticated call

```
Register form ─▶ POST /api/auth/register ─▶ validate ─▶ normalise email ─▶ bcrypt.hash ─▶ INSERT users(role='customer')
                                              └ unique violation (23505) → 409 CONFLICT
             ◀─ 201 {user}  → redirect /login with success toast
Login form    ─▶ POST /api/auth/login ─▶ find by email ─▶ bcrypt.compare (dummy hash if no user) ─▶ sign JWT {sub, role}
             ◀─ 200 {token, expiresIn, user}  → store token → set profile cache → redirect by role
Any request   ─▶ Authorization: Bearer … ─▶ authenticate: verify (HS256, exp) ─▶ load user by id ─▶ req.user={id,role}
```

### 5.2 Create ticket + AI classification

```
Customer form (optional "Suggest category & priority" → POST /api/ai/classify-ticket {subject, description}, customer-safe fields only)
Submit ─▶ POST /api/tickets (multipart: fields + optional attachment)
           ├─ validate + file checks
           ├─ TX: claim Idempotency-Key + INSERT ticket(status='new', customer_id=me)
           │      [+ attachment row] + INSERT ai_jobs   (all of it or none of it)
           ├─ respond 201 immediately
           └─ AiJobRunner: claim job (SKIP LOCKED) → classify → validate → UPSERT ticket_ai_analyses
              (failure ⇒ retried after 30 s and 2 min, then given up; agent UI offers "Run analysis")
Agent opens ticket ─▶ sees AI category/priority/summary/suggested resolution as SUGGESTIONS
Agent clicks "Apply suggestion" ─▶ PUT /api/tickets/:id {category, priority}   (human-in-the-loop)
```

### 5.3 AI-assisted reply (never automatic)

```
Agent clicks "Draft reply" ─▶ POST /api/ai/generate-response {ticketId}
        ├─ authorize agent; load ticket + PUBLIC messages (NOT internal notes) + customer's other tickets + KB articles
        ├─ provider call (timeout, retries) → validate output
        └─ 200 {draft}   (nothing stored, nothing sent)
Agent edits draft in textarea ─▶ clicks "Send reply" ─▶ POST /api/tickets/:id/messages {message, aiAssisted:true}
```

### 5.4 Knowledge-base chatbot

```
Boot:  load apps/support-api/knowledge/ (OKF v0.2 bundle) → in-memory concepts
       index articles and resolved tickets into kb_chunks (at start, then every minute)
Customer asks ─▶ POST /api/ai/chat {message, history?}
        ├─ router (code): greeting → fixed reply, no model call
        ├─ answer cache hit → stored verified answer, no model call
        ├─ daily token budget
        ├─ context: whole bundle while it fits, else hybrid search (pgvector + full-text)
        │           nothing relevant → fixed "I couldn't find that…", question recorded as a gap
        ├─ provider call → JSON {answered, answer, sourceIds, evidence, ticketIds}
        │    read-only tools: own tickets (customers), article search when not all articles are in the prompt
        └─ verify: every cited article is backed by a verbatim quote, or the ticket was really looked up;
           every number occurs in those sources; else one corrective retry, else fallback → 200
```

## 6. Cross-cutting concerns

| Concern       | Approach                                                                                                           | Doc                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| AuthN         | JWT HS256, `Authorization: Bearer`, `exp` 8h, user re-loaded per request                                           | [04](./04-auth-and-security.md)                               |
| AuthZ         | `authorize(role…)` for role gates + ownership predicate in service queries                                         | [04](./04-auth-and-security.md), [09](./09-business-logic.md) |
| Validation    | Zod schemas from `@support-system/contracts` via `validate()` middleware; AI output validated with Zod too         | [05](./05-backend-guide.md), [08](./08-ai-integration.md)     |
| Errors        | `AppErrors.*` → central handler → stable envelope & codes                                                          | [10](./10-error-handling.md)                                  |
| Logging       | One wide event per request (+ events for startup, shutdown, each AI job and each clean-up run); redaction built in | [05](./05-backend-guide.md)                                   |
| Config        | t3-env + Zod; fail fast on boot                                                                                    | [11](./11-environment-and-setup.md)                           |
| Rate limiting | global 100/15 min; stricter on `/auth/*` and `/ai/*`                                                               | [04](./04-auth-and-security.md)                               |
| Pagination    | `page`/`limit` query, `meta` in envelope                                                                           | [03](./03-api-reference.md)                                   |

## 7. Technology list (for the README / AI-integration write-up)

Node 24, Express 5, TypeScript 7, Zod 4, Drizzle ORM + `pg`, PostgreSQL, `better-result`, Pino + OpenTelemetry API, helmet, cors, compression, express-rate-limit, `bcryptjs`, `jsonwebtoken`, `@vercel/blob`, `ai` + `@ai-sdk/openai-compatible` (Nemotron 3.5 Lightning), `yaml` (OKF frontmatter) — React 19 (+ React Compiler), Vite 8, TanStack Router/Query, Tailwind CSS 4 — pnpm workspaces, Oxlint, Oxfmt, Vitest.

## 8. Known limits (acceptable for the assessment, mention in README)

- Attachments use Vercel Blob (`@vercel/blob`) via direct client uploads (and in-memory multipart fallback) behind `BlobStorage` — compatible with read-only serverless filesystems on Vercel.
- Sessions are rows in the database, so logout really ends them; the browser still keeps its token in `localStorage`, readable by any script that gets onto the page ([`14-decisions.md`](./14-decisions.md) D-05).
- AI jobs are stored in PostgreSQL, but the process that works through them is the API itself (a timer every 30 s plus a wake-up after each ticket). On a serverless host nothing runs between requests, so a scheduled call to `aiJobRunner.drain()` and `purgeExpired()` is needed there. Not built.
- Rate limits are counted in the memory of one API process; several instances each count for themselves.
- Search embeddings come from a hosted endpoint; while it is unavailable retrieval matches words only, which misses paraphrases.
- The search index and resolved-ticket memory are refreshed by a timer in the API process, like AI jobs.
