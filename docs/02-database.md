# 02 — Database

PostgreSQL + Drizzle ORM. Schema code: `packages/db/src/schema/` (split per table, re-exported from `index.ts`). Migrations: `packages/db/drizzle/` (generated, **committed** — deliverable DB-5).

> **Today:** `schema/index.ts` only has a placeholder `users` table (serial id, no password/role) and **no migration has ever been generated**. You may freely replace the placeholder; generate the first real migration from the final schema below. After a migration is committed, never edit it — add a new one.

## 1. Conventions

| Topic          | Rule                                                                                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| Table names    | plural `snake_case` (`users`, `tickets`, `messages`, `knowledge_base`, …)                                         |
| Column names   | `snake_case` in DB, `camelCase` in Drizzle TS (`createdAt: timestamp('created_at')`)                              |
| Primary keys   | `uuid` with `defaultRandom()` (non-guessable; matches `req.user.id: string`). _Replaces the scaffold's `serial`._ |
| Timestamps     | `timestamptz`, `defaultNow()`, `notNull`. `updated_at` also `$onUpdate(() => new Date())`                         |
| Enums          | Postgres enums (`pgEnum`) built from the tuples exported by `@support-system/contracts` — single source of truth  |
| Emails         | stored **lower-cased and trimmed**; unique index on `email`                                                       |
| Deletes        | hard deletes; FK behaviour listed below                                                                           |
| JSON/camelCase | The API serialises to camelCase; never leak column names like `password_hash`                                     |

## 2. Enums

```ts
// packages/contracts/src/enums.ts (new) — the only place these are defined
export const USER_ROLES = ['customer', 'agent'] as const;
export const TICKET_CATEGORIES = [
  'technical',
  'billing',
  'account',
  'general',
] as const;
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export const TICKET_STATUSES = [
  'new',
  'open',
  'in_progress',
  'resolved',
] as const;
// Stored as text, not a Postgres enum.
export const TICKET_SENTIMENTS = ['negative', 'neutral', 'positive'] as const;
```

Postgres: `user_role`, `ticket_category`, `ticket_priority`, `ticket_status`.

UI labels: Customer/Support Agent; Technical/Billing/Account/General; Low/Medium/High/Urgent; New/Open/In Progress/Resolved.

## 3. Tables

### 3.1 `users` (PDF §5 "Users")

| Column          | Type         | Constraints                             | PDF field             |
| --------------- | ------------ | --------------------------------------- | --------------------- |
| `id`            | uuid         | PK, default random                      | id                    |
| `name`          | varchar(100) | not null                                | name                  |
| `email`         | varchar(255) | not null, **unique**, stored lower-case | email                 |
| `password_hash` | varchar(100) | not null (bcrypt output ≈ 60 chars)     | **password** (hashed) |
| `role`          | `user_role`  | not null, default `customer`            | role                  |
| `created_at`    | timestamptz  | not null, default now                   | created_at            |
| `updated_at`    | timestamptz  | not null, default now, on update        | —                     |

Note: the PDF calls the column `password`; we name it `password_hash` so nobody mistakes it for plaintext. Mapping is intentional ([`14-decisions.md`](./14-decisions.md) D-09).

### 3.2 `tickets` (PDF §5 "Tickets")

| Column              | Type              | Constraints                                      | Notes                                                                                                                           |
| ------------------- | ----------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | uuid              | PK                                               |                                                                                                                                 |
| `customer_id`       | uuid              | not null, FK → `users.id` **ON DELETE RESTRICT** | owner                                                                                                                           |
| `assigned_agent_id` | uuid              | null, FK → `users.id` **ON DELETE SET NULL**     | must reference a user with role `agent` (checked in service)                                                                    |
| `subject`           | varchar(200)      | not null                                         | 3–200 chars                                                                                                                     |
| `description`       | text              | not null                                         | 10–5000 chars                                                                                                                   |
| `category`          | `ticket_category` | not null, default `general`                      | chosen by customer; agent can change                                                                                            |
| `priority`          | `ticket_priority` | not null, default `medium`                       | chosen by customer; agent can change                                                                                            |
| `status`            | `ticket_status`   | not null, default `new`                          |                                                                                                                                 |
| `first_response_at` | timestamptz       | null                                             | set on first **public agent** reply (response-time tracking, ST-5)                                                              |
| `resolved_at`       | timestamptz       | null                                             | set when status → `resolved`, cleared when it leaves `resolved`                                                                 |
| `created_at`        | timestamptz       | not null                                         |                                                                                                                                 |
| `updated_at`        | timestamptz       | not null                                         | bumped on any change **and** on every public message; not by an internal note, which would tell the customer something happened |
| `version`           | integer           | not null, default 1                              | +1 on every change; lets an update say which version it was based on (409 if stale)                                             |

Indexes:

- `(customer_id, updated_at, id)`, `(assigned_agent_id, updated_at, id)`, `(status, updated_at, id)`, `(priority, updated_at, id)`, `(updated_at, id)`, `(created_at, id)`: each one filters **and** delivers rows in list order, so a page of 10 reads about 10 index entries. `id` makes the order total; without it, tickets with equal timestamps can repeat or vanish between pages. PostgreSQL reads them backwards for `desc`.
- GIN trigram (`pg_trgm`) on `(subject, description)`, and on `users (name, email)`: makes `ILIKE '%…%'` search usable without reading the whole table. Terms shorter than 3 characters can't use it.

### 3.3 `messages` (PDF §5 "Messages")

| Column        | Type        | Constraints                                       | Notes                                                         |
| ------------- | ----------- | ------------------------------------------------- | ------------------------------------------------------------- |
| `id`          | uuid        | PK                                                |                                                               |
| `ticket_id`   | uuid        | not null, FK → `tickets.id` **ON DELETE CASCADE** |                                                               |
| `sender_id`   | uuid        | not null, FK → `users.id` **ON DELETE RESTRICT**  |                                                               |
| `message`     | text        | not null                                          | 1–5000 chars                                                  |
| `is_internal` | boolean     | not null, default false                           | **internal note** — agents only (FE-D6). _Added._             |
| `ai_assisted` | boolean     | not null, default false                           | agent started from an AI draft (audit). Agents only. _Added._ |
| `created_at`  | timestamptz | not null                                          |                                                               |

Index: `(ticket_id, created_at)`.

The ticket's original description is **not** copied into `messages`; the conversation view renders description first, then messages.

### 3.4 `knowledge_base` (PDF §5 "Knowledge Base")

**A read-only projection of the OKF bundle** ([`15-knowledge-okf.md`](./15-knowledge-okf.md) §7). The source of truth is the Markdown files in `apps/support-api/knowledge/`; `pnpm kb:sync` upserts rows by `slug`. The AI never reads this table (no retrieval, no search index).

| Column       | Type              | Constraints                 | Notes                                                   |
| ------------ | ----------------- | --------------------------- | ------------------------------------------------------- |
| `id`         | uuid              | PK                          |                                                         |
| `slug`       | varchar(200)      | not null, **unique**        | OKF concept id, e.g. `account/reset-password`. _Added._ |
| `title`      | varchar(200)      | not null                    |                                                         |
| `content`    | text              | not null                    | Markdown body (frontmatter stripped)                    |
| `category`   | `ticket_category` | not null, default `general` | from the bundle's first-level directory                 |
| `created_at` | timestamptz       | not null                    |                                                         |
| `updated_at` | timestamptz       | not null                    | _Added._                                                |

No full-text or vector index is needed.

### 3.5 `ticket_attachments` _(added — "Attachment (optional)")_

| Column          | Type         | Constraints                                                                                       |
| --------------- | ------------ | ------------------------------------------------------------------------------------------------- |
| `id`            | uuid         | PK                                                                                                |
| `ticket_id`     | uuid         | not null, FK → `tickets.id` ON DELETE CASCADE                                                     |
| `uploaded_by`   | uuid         | not null, FK → `users.id` RESTRICT                                                                |
| `original_name` | varchar(255) | not null (display only, sanitised)                                                                |
| `stored_name`   | varchar(255) | not null, unique (Vercel Blob pathname `tickets/<customerId>/<uuid><ext>`; never user-controlled) |
| `mime_type`     | varchar(100) | not null                                                                                          |
| `size_bytes`    | integer      | not null                                                                                          |
| `created_at`    | timestamptz  | not null                                                                                          |

Files are stored in **Vercel Blob** (`@vercel/blob`, default `BLOB_ACCESS=private`) under `tickets/<customerId>/<uuid><ext>`. Deleting a ticket also deletes its blobs via `@vercel/blob` `del()` (service step, best-effort, logged).

### 3.6 `ticket_ai_analyses` _(added — persists AI classification, AI-A1..A4)_

| Column                 | Type              | Constraints                                                                                        |
| ---------------------- | ----------------- | -------------------------------------------------------------------------------------------------- |
| `id`                   | uuid              | PK                                                                                                 |
| `ticket_id`            | uuid              | not null, **unique**, FK → `tickets.id` ON DELETE CASCADE (one latest analysis per ticket; upsert) |
| `category`             | `ticket_category` | not null                                                                                           |
| `priority`             | `ticket_priority` | not null                                                                                           |
| `summary`              | text              | not null                                                                                           |
| `suggested_resolution` | text              | not null                                                                                           |
| `sentiment`            | varchar(16)       | null; how the customer sounds, from the same call                                                  |
| `model`                | varchar(100)      | not null (which model produced it — audit)                                                         |
| `requested_at`         | timestamptz       | not null; when the run read the ticket. A run that read older text never replaces a newer analysis |
| `created_at`           | timestamptz       | not null                                                                                           |

**Customers never receive rows from this table** ([`09-business-logic.md`](./09-business-logic.md) §3).

### 3.7 `sessions` _(added — DB-backed session revocation, D-05)_

| Column         | Type         | Constraints                                        |
| -------------- | ------------ | -------------------------------------------------- |
| `id`           | uuid         | PK (matches JWT `sid`)                             |
| `user_id`      | uuid         | not null, FK → `users.id` ON DELETE CASCADE        |
| `token_hash`   | varchar(64)  | not null, **unique** (SHA-256 of JWT `jti` secret) |
| `expires_at`   | timestamptz  | not null                                           |
| `revoked_at`   | timestamptz  | null                                               |
| `last_seen_at` | timestamptz  | not null, default now                              |
| `user_agent`   | varchar(512) | null                                               |
| `ip_address`   | varchar(64)  | null                                               |
| `created_at`   | timestamptz  | not null, default now                              |

Indexes: `(user_id)`, `(expires_at)`.

### 3.8 `idempotency_keys` _(added — ACID race-safe request deduplication)_

| Column                      | Type                 | Constraints                                                                                              |
| --------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------- |
| `id`                        | uuid                 | PK                                                                                                       |
| `scope`                     | varchar(200)         | not null                                                                                                 |
| `key`                       | varchar(128)         | not null                                                                                                 |
| `request_hash`              | varchar(64)          | not null (HMAC-SHA-256 of the canonical request, keyed with a server secret: bodies can hold a password) |
| `status`                    | `idempotency_status` | not null (`in_progress` \| `completed`)                                                                  |
| `response_status`           | integer              | null                                                                                                     |
| `response_body`             | jsonb                | null                                                                                                     |
| `expires_at`                | timestamptz          | not null                                                                                                 |
| `created_at` / `updated_at` | timestamptz          | not null                                                                                                 |

Unique index: `(scope, key)`. Index: `(expires_at)`.

The key is claimed and completed **in the same transaction as the write it protects** (`runOnce` in `apps/support-api/src/utils/idempotency.ts`). A crash rolls both back; a concurrent duplicate waits on the unique index and then replays the first result. Expired rows are removed hourly.

### 3.9 `ai_jobs` _(added — classification that survives a restart, D-33)_

| Column       | Type        | Constraints                                                          |
| ------------ | ----------- | -------------------------------------------------------------------- |
| `ticket_id`  | uuid        | PK, FK → `tickets.id` ON DELETE CASCADE (at most one job per ticket) |
| `attempts`   | integer     | not null, default 0                                                  |
| `run_after`  | timestamptz | not null; when it may next be claimed                                |
| `claim_id`   | uuid        | null; the run that holds it                                          |
| `request_id` | varchar(64) | null; the HTTP request that queued it, for the logs                  |
| `created_at` | timestamptz | not null                                                             |

Index: `(run_after)`. A job is inserted in the transaction that creates or edits the ticket and deleted when it is done or given up.

### 3.10 `ai_usage` _(added — token accounting, D-44)_

One row per AI feature call: `feature`, `model`, `user_id` (null after the user is removed), `input_tokens`, `output_tokens`, `latency_ms`, `outcome`, `cached`, `created_at`. **Counts only, never prompts or answers.** Indexes: `(created_at)`, `(user_id, created_at)`. Feeds the daily budget and the Insights page.

### 3.11 `ticket_summaries` _(added — rolling conversation summary)_

`ticket_id` (PK, FK ON DELETE CASCADE), `summary`, `summarized_through` (timestamptz(6), read and written as text so no microsecond is lost), `message_count`, `model`, `updated_at`. Agent-only. Only messages newer than `summarized_through` are sent to the model next time.

### 3.12 `kb_chunks` _(added — search index, D-41)_

| Column                         | Type         | Constraints                                                            |
| ------------------------------ | ------------ | ---------------------------------------------------------------------- |
| `id`                           | uuid         | PK                                                                     |
| `source`                       | varchar(16)  | `article` \| `ticket`                                                  |
| `source_id`, `chunk_index`     | varchar, int | concept id or ticket id; **unique** with `source`                      |
| `ticket_id`                    | uuid         | null; FK → `tickets.id` ON DELETE CASCADE                              |
| `title`, `keywords`, `content` | text         | ticket rows are redacted and hold public messages only                 |
| `content_hash`                 | varchar(64)  | unchanged text is not embedded again                                   |
| `embedding`, `embedding_model` | vector(1024) | null until embedded; rows from another model are ignored by the search |
| `search_text`                  | tsvector     | generated; title weighted A, keywords B, content C                     |

Indexes: GIN on `search_text`, HNSW (cosine) on `embedding`. **A derived index:** it can be emptied and rebuilt with `pnpm kb:index`.

### 3.13 `answer_cache` _(added)_

PK `(bundle_hash, question_hash)`, `embedding` vector(1024) null, `response` jsonb, `hits`. The question text is not stored. Any article change gives a new `bundle_hash`, which retires every old answer.

### 3.14 `kb_gaps` _(added)_

PK `question_hash`, `question` (redacted, ≤ 300), `times_asked`, `last_asked_at`: the questions the articles could not answer.

## 4. Relationships

```
users 1 ──< tickets            (tickets.customer_id)
users 1 ──< tickets            (tickets.assigned_agent_id, optional)
tickets 1 ──< messages  >── 1 users (sender)
tickets 1 ──< ticket_attachments
tickets 1 ──1 ticket_ai_analyses
tickets 1 ──1 ai_jobs            (only while work is waiting)
tickets 1 ──0..1 ticket_summaries
tickets 1 ──0..1 kb_chunks       (resolved tickets only)
users 1 ──< ai_usage
knowledge_base, answer_cache, kb_gaps  (standalone)
```

## 5. Drizzle usage rules

- Import the client only through `database.query(fn, 'operation.name')` / `database.tx(fn, 'operation.name')` (`apps/support-api/src/utils/db.ts`). They return `Result<T, DatabaseError>` and attach the operation name to logs/errors. Do not use `database.client()` directly in services unless you immediately wrap errors.
- Re-export any drizzle operators you need from `packages/db/src/index.ts` (today: `sql, eq, and, or, desc, asc`). You will likely add `ilike, inArray, isNull, isNotNull, gte, lte, count`. Rebuild the package after editing.
- Always select explicit columns for user rows — **never** select/return `password_hash` outside `auth.service` login verification.
- Use transactions (`database.tx`) when a request writes more than one row (create ticket + attachment; add message + bump ticket).
- Map unique violations: `DatabaseError.cause.code === '23505'` → `AppErrors.conflict(...)` (e.g. duplicate email). Invalid-uuid errors (`22P02`) must be impossible because route params are validated as UUIDs first.
- Dynamic list filters are built with `and(...conditions.filter(Boolean))`; user search text must have `%`/`_` escaped before `ilike`.

## 6. Migrations workflow

```bash
# edit packages/db/src/schema/*.ts
pnpm db:generate        # writes packages/db/drizzle/NNNN_name.sql  → REVIEW the SQL, commit it
pnpm db:migrate         # applies pending migrations to DATABASE_URL
```

Gotcha: `drizzle.config.ts` reads `process.env.DATABASE_URL` and **does not load `.env` files**. Either export it (`set -a; source apps/support-api/.env; set +a`) or add a small `import 'dotenv/config'` + `packages/db/.env`. Pick one, document in README ([`11-environment-and-setup.md`](./11-environment-and-setup.md)).

**pgvector.** Migration `0002_retrieval_and_usage.sql` starts with `CREATE EXTENSION IF NOT EXISTS vector`. The server must have pgvector installed (Postgres.app and the `pgvector/pgvector` image do), and because it is not a trusted extension, a superuser or the host has to run or allow that statement.

`pnpm db:push` is acceptable for throw-away local experiments only; the repo must always contain real migrations.

## 7. Seed data (`pnpm db:seed` — new script in `packages/db`, e.g. `src/seed.ts`)

Idempotent (upsert by email/title). **Refuses to run when `NODE_ENV=production`.**

| Data                 | Content                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agents               | `agent1@support.test` "Alex Agent", `agent2@support.test` "Sam Support"                                                                              |
| Customers            | `customer1@support.test` "Chris Customer", `customer2@support.test` "Jamie Customer"                                                                 |
| Passwords            | one shared **demo-only** password printed by the script and documented in README (e.g. `Passw0rd!demo`). Hash with the same bcrypt helper as the API |
| Knowledge            | not part of `db:seed` data; run `pnpm kb:sync` (also invoked at the end of seeding) to project the OKF bundle into `knowledge_base`                  |
| Sample tickets (≈ 6) | spread across statuses/priorities/categories, some assigned, with 1–3 messages and one internal note, so the dashboard isn't empty on first run      |

Knowledge content lives in the OKF bundle (starter articles already cover the PDF example questions: password reset, refund, account details, contact support) — see [`15-knowledge-okf.md`](./15-knowledge-okf.md).
