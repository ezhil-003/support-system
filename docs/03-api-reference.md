# 03 — REST API reference

This document is the **interface contract** between `support-api` and `support-panel`. Change it in the same commit as any behavioural change. Zod request/response schemas live in `@support-system/contracts` and must match what is written here.

- **Base URL:** `http://localhost:4000/api` (the scaffold mounts at `/api/v1` — change it to `/api`, update the health-check skip path in the rate limiter; see [`14-decisions.md`](./14-decisions.md) D-01).
- **Format:** JSON (`Content-Type: application/json`), except ticket creation which also accepts `multipart/form-data`.
- **Auth:** `Authorization: Bearer <jwt>` on everything except those marked _public_.
- **Naming:** JSON keys camelCase; enum values lowercase (see [`docs/README.md`](./README.md)); ids are UUIDs; timestamps are ISO-8601 UTC strings.

## 1. Envelope

Success:

```json
{
  "success": true,
  "data": {},
  "meta": { "page": 1, "limit": 10, "total": 42, "totalPages": 5 }
}
```

`meta` only on paginated lists. `204 No Content` has no body.

Failure (see [`10-error-handling.md`](./10-error-handling.md)):

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed",
    "details": [{ "path": "email", "message": "Invalid email address" }]
  }
}
```

`details` appears for validation errors only. `stack` appears only when `NODE_ENV=development`.

## 2. Status codes and error codes

| HTTP            | `error.code`                        | When                                                                            |
| --------------- | ----------------------------------- | ------------------------------------------------------------------------------- |
| 200 / 201 / 204 | —                                   | OK / created / deleted                                                          |
| 400             | `VALIDATION_ERROR`                  | body/query/param/file validation, malformed JSON                                |
| 401             | `UNAUTHORIZED`                      | missing/invalid/expired token, bad login credentials                            |
| 403             | `FORBIDDEN`                         | authenticated but role/action not allowed                                       |
| 404             | `NOT_FOUND`                         | unknown route/resource, **or a ticket the caller may not see**                  |
| 409             | `CONFLICT`                          | duplicate email                                                                 |
| 429             | `RATE_LIMITED`                      | rate limit (our limiter or upstream AI limit) — `Retry-After` header when known |
| 500             | `INTERNAL_ERROR` / `DATABASE_ERROR` | unexpected — generic message only                                               |
| 502             | `EXTERNAL_SERVICE_ERROR`            | AI provider failed or returned unusable output                                  |
| 503             | `SERVICE_UNAVAILABLE`               | server draining/shutting down                                                   |

## 3. Shared pagination/query rules

`GET` lists accept `page` (default 1, ≥1) and `limit` (default 10, 1–100). Unknown query keys are ignored. Invalid values → `400`.

## 4. Auth

### `POST /api/auth/register` — public

Rate limit: 10 / 15 min / IP.

Request

```json
{
  "name": "Chris Customer",
  "email": "chris@example.com",
  "password": "Passw0rd!",
  "confirmPassword": "Passw0rd!"
}
```

Validation: `name` 2–100 (trimmed); `email` valid, ≤255, lower-cased; `password` 8–72 chars, ≥1 letter and ≥1 digit; `confirmPassword` === `password`. Extra keys (e.g. `role`) → `400`.

Responses

- `201` `{ "success": true, "data": { "user": { "id", "name", "email", "role": "customer", "createdAt" } } }`
- `400` validation (`details` per field, e.g. `confirmPassword: "Passwords do not match"`)
- `409` `CONFLICT` — `"An account with this email already exists"` (`details: [{path:'email',…}]`)

### `POST /api/auth/login` — public

Rate limit: 10 / 15 min / IP (successful logins counted too; keep simple).

Request `{ "email": "chris@example.com", "password": "Passw0rd!" }`

Responses

- `200`

```json
{
  "success": true,
  "data": {
    "token": "<jwt>",
    "tokenType": "Bearer",
    "expiresIn": 28800,
    "user": {
      "id": "…",
      "name": "Chris Customer",
      "email": "chris@example.com",
      "role": "customer",
      "createdAt": "…"
    }
  }
}
```

- `400` malformed input · `401` `"Invalid email or password"` (identical message for unknown email and wrong password)

### `GET /api/auth/profile` — any authenticated role

- `200` `{ data: { user: { id, name, email, role, createdAt } } }`
- `401` token missing/invalid/expired, or session revoked / user no longer exists

### `POST /api/auth/logout` — any authenticated role

Revokes the active DB session (`sessions.revoked_at = NOW()`), immediately invalidating the Bearer token on the server.

- `200` `{ "success": true, "data": { "revoked": true } }`
- `401` token missing/invalid/expired/already revoked

### `POST /api/auth/logout-all` — any authenticated role

Revokes all active DB sessions for the authenticated user.

- `200` `{ "success": true, "data": { "revokedCount": 2 } }`

**Idempotency:** `POST /api/auth/register`, `POST /api/tickets` and `POST /api/tickets/:id/messages` accept an optional `Idempotency-Key` header (1–128 visible ASCII chars). Sending the same key with the same payload again returns the original `2xx` response with `Idempotency-Replayed: true`, including when both arrive at the same time (the second waits for the first). The same key with a different payload returns `409 CONFLICT`. Failed requests are not remembered, so the key can be used again after a `4xx`/`5xx`.

## 5. Tickets

Ticket object (what is returned varies by role):

```jsonc
{
  "id": "uuid",
  "subject": "Cannot log in",
  "description": "…",
  "category": "account",            // technical|billing|account|general
  "priority": "high",               // low|medium|high|urgent
  "status": "new",                  // new|open|in_progress|resolved
  "customer": { "id": "uuid", "name": "Chris", "email": "chris@…" },  // email: agents only
  "assignedAgent": { "id": "uuid", "name": "Alex Agent" } | null,
  "attachments": [ { "id", "originalName", "mimeType", "sizeBytes", "createdAt" } ],
  "aiAnalysis": { "category", "priority", "summary", "suggestedResolution", "model", "createdAt" } | null, // AGENTS ONLY, detail only
  "firstResponseAt": "…" | null,    // agents only
  "resolvedAt": "…" | null,
  "createdAt": "…", "updatedAt": "…",
  "version": 4                      // detail only; send it back as expectedVersion
}
```

List items omit `description` (send `descriptionPreview`, first 160 chars), `attachments`, `aiAnalysis`. Detail adds `messages`:

```jsonc
"messages": [
  { "id": "uuid", "message": "…", "isInternal": false,        // isInternal & aiAssisted: agents only
    "aiAssisted": false,
    "sender": { "id": "uuid", "name": "Alex Agent", "role": "agent" },
    "createdAt": "…" }
]
```

Customers receive **only** `isInternal=false` messages, filtered in SQL.

### `POST /api/tickets/attachments/upload-token` — customer

Mints a short-lived (5 min), single-path Vercel Blob client upload token so the SPA can upload files directly from the browser to Vercel Blob (bypassing Vercel's 4.5 MB serverless function body limit).

Request (JSON):

```json
{
  "filename": "receipt.pdf",
  "mimeType": "application/pdf",
  "sizeBytes": 128400
}
```

Validation: `sizeBytes` 1..`MAX_UPLOAD_BYTES` (5 MB); MIME + extension allow-list match (`image/png`, `image/jpeg`, `image/webp`, `application/pdf`, `text/plain`).

Response `200`:

```json
{
  "success": true,
  "data": {
    "clientToken": "<scoped-vercel-blob-client-token>",
    "pathname": "tickets/<customerId>/<uuid>.pdf",
    "access": "private",
    "contentType": "application/pdf",
    "maxBytes": 5242880,
    "expiresAt": "…"
  }
}
```

The browser uploads directly via `@vercel/blob/client` `put(pathname, file, { access, token: clientToken, contentType })`, then sends `{ pathname, originalName }` in `POST /api/tickets`. Errors: `400` validation · `401` · `403` agent · `502` storage unconfigured/unavailable.

### `POST /api/tickets` — customer

JSON (with optional `attachment: { pathname, originalName }` from the direct Vercel Blob upload flow) or `multipart/form-data` (parsed in memory without `multer` and uploaded server-side to Vercel Blob; subject to Vercel's 4.5 MB function limit when deployed serverless). Rate limit: global.

| Field         | Rule                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `subject`     | 3–200 chars, trimmed                                                                                               |
| `description` | 10–5000 chars                                                                                                      |
| `category`    | enum; default `general`                                                                                            |
| `priority`    | enum; default `medium`                                                                                             |
| `attachment`  | optional: `{ pathname, originalName }` JSON ref (verified via Blob `head` + owner prefix) or multipart file ≤ 5 MB |

Behaviour: status `new`, `customer_id` = caller, verifies/stores attachment in Vercel Blob, persists ticket+attachment in one transaction (rolling back blob on DB error; `409` if pathname already linked), then background AI classification from a stored job ([`08-ai-integration.md`](./08-ai-integration.md) §3). Returns `201 { data: { ticket } }` immediately (before AI finishes).
Errors: `400` validation/file type/size/unowned blob · `401` · `403` if caller is an agent · `409` duplicate blob ref · `502` blob storage unavailable.

### `GET /api/tickets` — customer | agent

Scoping: customer → only own tickets (always); agent → all tickets.

Query: `page`, `limit`, `status`, `priority`, `category` (single enum value each), `assignedTo` (`me` | `unassigned` | uuid — agents only; ignored for customers), `q` (search; agents: subject, description, customer name/email; customers: subject, description), `sort` (`createdAt` | `updatedAt` | `priority`; default `updatedAt`), `order` (`asc` | `desc`; default `desc`), `createdFrom`/`createdTo` (ISO dates, stretch ST-1).

`200 { data: Ticket[], meta }` (list-item shape). `priority` sort orders urgent > high > medium > low.

### `GET /api/tickets/stats` — agent

Declared **before** `/:id` in the router.

`200 { data: { total, new, open, inProgress, resolved } }` (all integers; `total` = sum of all tickets, not just filtered). Stretch (ST-4/5) adds `byCategory`, `byPriority`, `last7Days`, `avgFirstResponseMinutes`.

### `GET /api/tickets/:id` — customer (own) | agent (any)

`200 { data: { ticket } }` (detail shape + `messages`). `400` bad uuid · `404` not found **or not owned by the customer**.

### `PUT /api/tickets/:id` — customer (own) | agent

Partial update. Body keys are strict per role; unknown keys → `400`.

| Caller                             | Allowed keys                                                                                        | Constraints                                       |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| customer                           | `subject`, `description`                                                                            | only while ticket `status = new`; otherwise `403` |
| customer sending an agent-only key | —                                                                                                   | `403 FORBIDDEN`                                   |
| agent                              | `status`, `priority`, `category`, `assignedAgentId` (uuid \| `null` to unassign), `expectedVersion` | `status` ∈ `open                                  | in_progress | resolved`(cannot set back to`new`); `assignedAgentId`must be an existing`agent` user |

`expectedVersion` (integer, optional, agents) is the `version` the change was based on. If the ticket changed since, nothing is written and the answer is `409 CONFLICT` "This ticket changed since you opened it…". Without it the last write wins.

Side effects (see [`09-business-logic.md`](./09-business-logic.md) §2): assigning a `new` ticket → `open`; `resolved` sets `resolvedAt`; leaving `resolved` clears it; `updatedAt` bumps.
`200 { data: { ticket } }` · `400` · `403` · `404` · `409`. A customer edit of the text queues a new AI classification.

### `DELETE /api/tickets/:id` — customer (own, `status = new` only) | agent (any)

`204`. Cascades messages, attachments, AI analysis; deletes files. `403` customer deleting a non-`new` ticket · `404`.

### `POST /api/tickets/:id/messages` — customer (own) | agent

Request

```json
{
  "message": "Thanks, trying that now.",
  "isInternal": false,
  "aiAssisted": false
}
```

- `message` 1–5000 chars (trimmed, non-empty).
- `isInternal` and `aiAssisted`: **agents only**; a customer sending either (even `false` is tolerated, `true` → `403`).
- Customers may post on their own tickets in any status. Posting on a `resolved` ticket reopens it (`open`).
- Agent public reply: sets `firstResponseAt` if null; if ticket unassigned, assigns the replying agent; `new` → `open`. Internal notes change nothing on the ticket, not even `updatedAt`.

`201 { data: { message } }` (message object as above) · `400` · `403` · `404`.

### `GET /api/tickets/:id/attachments/:attachmentId` — customer (own) | agent

Verifies ticket visibility in SQL, fetches the blob stream from Vercel Blob via `@vercel/blob` `get()`, and streams it with `Content-Disposition: attachment; filename*=UTF-8''…`, stored `Content-Type`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`. The SPA fetches it with the Bearer header and saves the blob (an `<a href>` cannot send the header). `404` if the ticket isn't visible to the caller or the attachment isn't on that ticket.

## 6. Agents

### `GET /api/agents` — agent

`200 { data: [ { "id", "name", "email" } ] }` sorted by name. Powers the "Assign to" dropdown.

## 7. AI (full behaviour in [`08-ai-integration.md`](./08-ai-integration.md))

All AI routes require auth and have a **per-user** limiter (default 20 requests / 5 min). Upstream failures → `502`, upstream rate limit → `429`, never a raw provider message.

### `POST /api/ai/classify-ticket` — customer | agent

Body is **one of**:

- `{ "subject": "…", "description": "…" }` — _draft mode_. Stateless, nothing stored. Customers and agents.
- `{ "ticketId": "uuid" }` — _ticket mode_. Agents (any ticket) and customers (own ticket). Runs analysis and **upserts** `ticket_ai_analyses`.

Response `200`

```json
{
  "success": true,
  "data": {
    "category": "billing",
    "priority": "high",
    "summary": "Customer was charged twice for the March invoice.",
    "suggestedResolution": "Verify the duplicate charge in billing, refund one payment, confirm with the customer.",
    "persisted": true
  }
}
```

**Customer callers receive only `category` and `priority`** (summary/suggestedResolution are agent-facing and omitted).

### `POST /api/ai/generate-response` — agent

Request `{ "ticketId": "uuid", "tone": "friendly" | "formal" (optional, default friendly), "instructions": "string ≤ 500 (optional)" }`
Response `200 { data: { "draft": "Hi Chris, …", "model": "…", "usedArticleIds": ["account/reset-password"] } }`. `usedArticleIds` are the articles the model says it used, limited to ones it was given

Pure suggestion: **nothing is stored or sent.** The agent edits the draft and sends it with `POST /api/tickets/:id/messages` (`aiAssisted: true`). Internal notes are excluded from the prompt.

### `POST /api/ai/chat` — customer | agent

Request

```json
{
  "message": "How can I reset my password?",
  "history": [
    { "role": "user", "content": "…" },
    { "role": "assistant", "content": "…" }
  ]
}
```

`message` 1–1000 chars; `history` optional, ≤ 10 entries, each `content` ≤ 2000, roles `user|assistant` only (the server re-validates; system role is never accepted).

Response `200`

```json
{
  "success": true,
  "data": {
    "answered": true,
    "answer": "You can reset your password from the login page by choosing “Forgot password”…",
    "sources": [
      { "id": "account/reset-password", "title": "How to reset your password" }
    ],
    "tickets": [
      { "id": "uuid", "subject": "Invoice missing", "status": "open" }
    ]
  }
}
```

`tickets` is present only when a **customer** asked about their own tickets and the answer names some (at most 4). `id`, `subject` and `status` come from the database, not from the model. Agents get no ticket lookups in the chat.

When no relevant article exists: `answered: false`, a fixed fallback `answer`, `sources: []`.

Source `id`s are **OKF concept ids** (bundle-relative path without `.md`), not UUIDs. Answers are produced from the knowledge bundle held in the model's context and verified server-side ([`08-ai-integration.md`](./08-ai-integration.md) §5.2).

### `GET /api/knowledge-base` — customer | agent _(optional, stretch)_

Lists help articles from the `knowledge_base` projection for a "Help articles" page: `200 { data: [ { "slug", "title", "category", "updatedAt" } ] }`; `GET /api/knowledge-base/:slug` adds `content` (Markdown, render as text or via a sanitising renderer). Not used by the AI.

### `POST /api/ai/summarize-ticket` — agent

Request `{ "ticketId": "uuid" }`. Response `200 { data: { "summary", "messageCount", "newMessages", "updatedAt" } }`.

The summary is stored and updated incrementally from **public** messages only. `newMessages: 0` means the stored summary was still current and no model was called.

### Added fields

- `classify-ticket` (agents) also returns `sentiment` (`negative` | `neutral` | `positive`); ticket detail for agents carries it in `aiAnalysis`.
- `generate-response` also returns `reviewNotes?: string[]` (statements no agent has made, to check before sending), `guidance?: [{ id, title }]` (internal guidance the draft followed) and `similarTickets?: [{ ticketId, subject }]` (resolved tickets it looked at).

### Progress events

`generate-response` and `chat` answer with `text/event-stream` when the request sends `Accept: text/event-stream`; without it they answer with JSON as above.

```
event: stage    data: {"stage":"searching" | "looking_up" | "writing" | "checking"}
event: result   data: <the same object as the JSON `data`>
event: error    data: {"code":"…","message":"…","retryAfterSeconds":30}
```

Only progress is streamed, never the model's text: an answer is sent once it has passed every check (D-43). A failure before the first event is an ordinary HTTP error.

### Daily budget

Besides the request limiter, each user has a token budget per UTC day (`AI_DAILY_TOKEN_BUDGET`, 0 = off). When it is spent, AI routes answer `429 RATE_LIMITED` with `Retry-After`. Cached answers and small talk stay free.

## 7a. Insights and suggestions

| Endpoint                                    | Role           | `200 data`                                                                                                                                         |
| ------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/analytics/tickets`                | agent          | `{ byStatus, byCategory, byPriority, createdByDay (14 days), avgFirstResponseMinutes, avgResolutionMinutes, awaitingFirstResponse }`               |
| `GET /api/analytics/ai`                     | agent          | `{ days (7, tokens), features: [{ feature, calls, free, inputTokens, outputTokens }], gaps: [{ question, timesAsked, lastAskedAt }] }`             |
| `GET /api/tickets/:id/similar`              | agent          | up to 3 resolved tickets: `{ ticketId, subject, summary, resolvedAt }`                                                                             |
| `GET /api/tickets/:id/assignee-suggestions` | agent          | up to 3 agents: `{ id, name, openTickets, resolvedInCategory }`. A proposal only; assigning is still `PUT /api/tickets/:id`                        |
| `GET /api/knowledge/suggestions?q=`         | customer/agent | `q` 3–200 chars. Help articles that may answer a ticket being written: `[{ id, title, description, body }]`. No model call, customer articles only |

## 8. Health

### `GET /api/health` — public

`200`/`503` `{ "status": "OK" | "DEGRADED", "database": { "status": "connected" | "error" | "unconfigured", … }, "timestamp": "…" }` (existing behaviour, new path). Not wrapped in the envelope (infrastructure probe).

## 9. Authorization matrix (summary)

| Endpoint                               | Public |                   Customer                   |                   Agent                    |
| -------------------------------------- | :----: | :------------------------------------------: | :----------------------------------------: |
| POST /auth/register, /auth/login       |   ✔    |                      ✔                       |                     ✔                      |
| GET /auth/profile                      |        |                      ✔                       |                     ✔                      |
| POST /tickets/attachments/upload-token |        |                      ✔                       |                   ✖ 403                    |
| POST /tickets                          |        |                      ✔                       |                   ✖ 403                    |
| GET /tickets                           |        |                     own                      |                    all                     |
| GET /tickets/stats                     |        |                    ✖ 403                     |                     ✔                      |
| GET /tickets/:id                       |        |                own (else 404)                |                     ✔                      |
| PUT /tickets/:id                       |        | own, `subject/description`, only while `new` | `status/priority/category/assignedAgentId` |
| DELETE /tickets/:id                    |        |            own, only while `new`             |                     ✔                      |
| POST /tickets/:id/messages             |        |               own, public only               |            ✔ public or internal            |
| GET attachments                        |        |                     own                      |                     ✔                      |
| GET /agents                            |        |                    ✖ 403                     |                     ✔                      |
| POST /ai/classify-ticket               |        |   draft ✔ / own ticket ✔ (reduced fields)    |                   ✔ full                   |
| POST /ai/generate-response             |        |                    ✖ 403                     |                     ✔                      |
| POST /ai/chat                          |        |                      ✔                       |                     ✔                      |
| POST /ai/summarize-ticket              |        |                    ✖ 403                     |                     ✔                      |
| GET /analytics/*                       |        |                    ✖ 403                     |                     ✔                      |
| GET /tickets/:id/similar, …/assignee-… |        |                    ✖ 403                     |                     ✔                      |
| GET /knowledge/suggestions             |        |                      ✔                       |                     ✔                      |
| GET /knowledge-base (optional)         |        |                      ✔                       |                     ✔                      |

## 10. Example calls

```bash
# login
curl -s localhost:4000/api/auth/login -H 'content-type: application/json' \
  -d '{"email":"customer1@support.test","password":"<demo password>"}'

# create ticket with attachment
curl -s localhost:4000/api/tickets -H "authorization: Bearer $TOKEN" \
  -F subject='Charged twice' -F description='I was charged twice for March…' \
  -F category=billing -F priority=high -F attachment=@receipt.pdf

# agent: stats, then assign
curl -s localhost:4000/api/tickets/stats -H "authorization: Bearer $AGENT_TOKEN"
curl -s -X PUT localhost:4000/api/tickets/$ID -H "authorization: Bearer $AGENT_TOKEN" \
  -H 'content-type: application/json' -d '{"assignedAgentId":"'$AGENT_ID'"}'
```

A Postman collection (`docs/postman/support-portal.postman_collection.json`) with an environment (`baseUrl`, `customerToken`, `agentToken`) and a login test script that stores tokens is a deliverable (6) — generate it from this document.
