# 09 — Business logic

The rules the services must implement and the tests must prove. When a rule here conflicts with an assumption in code, the rule wins (or change this file deliberately).

## 1. Domain vocabulary

| Term              | Meaning                                                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer          | End user who raises tickets. Created via public registration.                                                                                      |
| Agent             | Support staff. Created by seed only. Sees all tickets.                                                                                             |
| Ticket            | A support request: subject, description, category, priority, status, owner (customer), optional assignee.                                          |
| Message           | One entry in a ticket's conversation. Either **public** (visible to customer) or **internal note** (agents only).                                  |
| AI analysis       | AI's _suggested_ category/priority/summary/resolution. Advisory, agent-only.                                                                       |
| Knowledge concept | One OKF Markdown article in `apps/support-api/knowledge/` used by the chatbot and reply drafting ([`15-knowledge-okf.md`](./15-knowledge-okf.md)). |

## 2. Ticket lifecycle

```
            customer creates
                  │
                  ▼
               [ new ] ──(agent assigned, or agent public reply)──▶ [ open ]
                                                                     │  ▲
                                         agent sets in_progress ───▶ │  │ customer follow-up on resolved
                                                                     ▼  │ (auto-reopen)
                                                               [ in_progress ]
                                                                     │
                                                       agent sets resolved
                                                                     ▼
                                                                [ resolved ] ──▶ (customer message) ──▶ [ open ]
```

Rules:

1. A ticket is created with `status = new`, `customer_id = caller`.
2. Agents may set status to `open`, `in_progress`, or `resolved` (any of the three from any state). **Nobody can set `new`.** (Prevents "un-triaging".)
3. Assigning an agent (or reassigning) to a `new` ticket moves it to `open`. Assignment never changes other statuses.
4. Unassigning (`assignedAgentId: null`) leaves the status as is.
5. An agent's **public** reply:
   - sets `first_response_at` if it is null,
   - assigns the replying agent if the ticket is unassigned,
   - moves `new` → `open`.
     An **internal note** does none of that.
6. A customer message on a `resolved` ticket sets status `open` and clears `resolved_at`.
7. Entering `resolved` sets `resolved_at = now()`; leaving it clears `resolved_at`.
8. Any ticket change or new **public** message sets `updated_at = now()` and adds 1 to `version`. An internal note changes neither: the customer would see that "something" happened.
   - An agent update may name the version it was based on (`expectedVersion`); if the ticket moved on, it is refused with `409` and nothing is written.
9. `assignedAgentId` must reference an existing user whose role is `agent`; otherwise `400` (`field: assignedAgentId`).
10. Multi-row effects (message insert + ticket update; ticket + attachment) happen in **one transaction**.
11. Deleting a ticket cascades to messages, attachments (DB) and removes files from Vercel Blob (service, best-effort).

## 3. Permission matrix (authoritative)

| Action                                         | Customer                                           | Agent                                  |
| ---------------------------------------------- | -------------------------------------------------- | -------------------------------------- |
| Create ticket                                  | ✔                                                  | ✖ (403)                                |
| List tickets                                   | own only                                           | all                                    |
| View ticket                                    | own only (else 404)                                | any                                    |
| See internal notes                             | ✖ (filtered in SQL)                                | ✔                                      |
| See AI analysis                                | ✖                                                  | ✔                                      |
| See assignee                                   | name only                                          | name + id                              |
| See customer email                             | own (themselves)                                   | ✔                                      |
| Edit subject/description                       | own, only while `new`                              | ✖ (agents don't rewrite customer text) |
| Change status / priority / category / assignee | ✖ (403)                                            | ✔                                      |
| Delete ticket                                  | own, only while `new`                              | any                                    |
| Post public message                            | own ticket                                         | any ticket                             |
| Post internal note                             | ✖ (403)                                            | ✔                                      |
| Download attachment                            | own ticket                                         | any                                    |
| Stats                                          | ✖                                                  | ✔                                      |
| List agents                                    | ✖                                                  | ✔                                      |
| `classify-ticket`                              | draft mode, or own ticket (category+priority only) | full                                   |
| `generate-response`                            | ✖                                                  | ✔                                      |
| `chat`                                         | ✔                                                  | ✔                                      |

Why 404 (not 403) for someone else's ticket: don't confirm the existence of other customers' tickets. Why 403 for a customer calling an agent-only route: the route is known; the role is just insufficient.

## 4. Validation rules (shared contracts)

| Field                    | Rule                                     |
| ------------------------ | ---------------------------------------- |
| name                     | trim, 2–100                              |
| email                    | trim, lower-case, valid format, ≤ 255    |
| password                 | 8–72, ≥ 1 letter, ≥ 1 digit              |
| ticket.subject           | trim, 3–200                              |
| ticket.description       | trim, 10–5000                            |
| category/priority/status | enums only                               |
| message                  | trim, 1–5000                             |
| attachment               | ≤ 5 MB; png/jpeg/webp/pdf/txt            |
| ids                      | UUID                                     |
| page / limit             | ints; page ≥ 1; limit 1–100 (default 10) |
| search `q`               | trim, ≤ 100 chars; `%`/`_` escaped       |

Client messages (examples): "Full name is required", "Enter a valid email address", "Password must be at least 8 characters and include a letter and a number", "Passwords do not match", "Subject must be at least 3 characters".

## 5. Dashboard & list logic

- **Stats** (`GET /tickets/stats`): one grouped query `SELECT status, count(*) FROM tickets GROUP BY status`; `total` = sum. Always global (not affected by list filters). Zero-fill missing statuses.
- **List filters** combine with AND. `assignedTo=me` → `assigned_agent_id = actor.id`; `unassigned` → `IS NULL`; uuid → equals.
- **Search** `q`: `ILIKE %q%` on subject, description, and (agents) `users.name`/`users.email` of the customer (join). OR across fields, AND with other filters. Backed by trigram indexes. `%` and `_` are matched literally.
- **Sort**: `priority` uses a CASE rank (`urgent=4 … low=1`), tie-break `updated_at`, then `id`, in the same direction, for stable pagination. Default `updated_at desc`.
- **Pagination**: `offset = (page-1)*limit`; `meta.total` from a count with the same filters (use `Promise.all`/single transaction). `totalPages = ceil(total/limit)` (min 1). Page beyond range → empty `data`, not an error.
- **Customer list** always has `customer_id = actor.id` ANDed in, regardless of query params (ignore `assignedTo`).

## 6. AI-related rules

1. Ticket creation succeeds even if AI is down.
2. AI never changes a ticket by itself. It only writes to `ticket_ai_analyses`. Applying a suggestion is an explicit agent `PUT`.
3. Draft generation stores nothing and sends nothing; the sent message is a normal message (`aiAssisted` flag for audit only).
4. Internal notes are never included in AI prompts for drafting.
5. Chatbot answers only from the knowledge bundle; unanswerable (or ungrounded: unknown cited id / evidence quote not found in the article) → fixed fallback + suggestion to open a ticket.
6. Customers never see AI analysis; customer-mode classification returns only category+priority.
7. All AI output is validated before use ([`08-ai-integration.md`](./08-ai-integration.md) §6).

## 7. Registration & login logic

See [`04-auth-and-security.md`](./04-auth-and-security.md). Business-relevant points: public signup → `customer` only; email unique case-insensitively; login failure message is generic; successful login returns user + token; profile endpoint is the source of truth for the current role.

## 8. Attachments logic

- Optional, single file at ticket creation (table supports more for later).
- Allowed: PNG, JPEG, WebP, PDF, plain text; ≤ 5 MB. Validate MIME **and** extension; reject mismatches.
- Stored in Vercel Blob under `tickets/<customerId>/<uuid><ext>` (default `private` store); displayed with the sanitised original name.
- Visible to the ticket owner and agents only.

## 9. Edge cases to cover in tests

| Case                                                                    | Expected                                                   |
| ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| Register with existing email in different case (`A@x.com` vs `a@x.com`) | 409                                                        |
| Register body includes `"role":"agent"`                                 | 400 (unknown key) — and no user created                    |
| Two concurrent registrations, same email                                | exactly one 201, one 409                                   |
| Login with unknown email vs wrong password                              | same 401 body                                              |
| Token for deleted user                                                  | 401                                                        |
| Expired token                                                           | 401                                                        |
| Customer B `GET/PUT/DELETE /tickets/{A's}`                              | 404 each; `POST …/messages` 404                            |
| Customer `PUT` with `status`                                            | 403                                                        |
| Customer `PUT` subject after status ≠ new                               | 403                                                        |
| Customer posts `isInternal: true`                                       | 403                                                        |
| Customer ticket detail never contains internal notes / `aiAnalysis`     | assert on response                                         |
| Agent assigns to a customer id                                          | 400                                                        |
| Agent sets status `new`                                                 | 400                                                        |
| Assign on `new` ticket                                                  | status becomes `open`                                      |
| First public agent reply                                                | `firstResponseAt` set once; second reply doesn't change it |
| Customer follow-up on `resolved`                                        | status `open`, `resolvedAt` null                           |
| Invalid UUID in `:id`                                                   | 400, not 500                                               |
| `/tickets/stats`                                                        | reachable (not captured by `/:id`)                         |
| `page=999`                                                              | 200 with empty `data`                                      |
| `limit=1000`                                                            | 400 (or clamped—pick one, document, test)                  |
| Search containing `%` or `_`                                            | treated literally                                          |
| AI down during ticket creation                                          | ticket created, no analysis row                            |
| Chat with unanswerable question                                         | `answered:false`, model not called                         |
| Oversized / disallowed attachment                                       | 400, no ticket created, no file left on disk               |
