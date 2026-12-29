# 04 — Authentication, authorization & security

## 1. Overview

| Aspect           | Decision                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Credential       | email + password                                                                                                          |
| Password storage | `bcryptjs`, cost factor 12 (`BCRYPT_ROUNDS`), column `users.password_hash`                                                |
| Session          | DB-backed `sessions` table + HS256 JWT (`sub`, `role`, `sid`, `jti` secret hash), `exp` = `JWT_EXPIRES_IN` (default `8h`) |
| Transport        | `Authorization: Bearer <token>` header                                                                                    |
| Roles            | `customer`, `agent` (RBAC)                                                                                                |
| Logout           | Server-side session revocation (`POST /api/auth/logout`, `POST /api/auth/logout-all`) + client token/cache disposal       |

Why `bcryptjs` (pure JS) and not `bcrypt`/`argon2`: pnpm is configured to block native build scripts except `esbuild` and `lightningcss` (`allowBuilds` in `pnpm-workspace.yaml`), so native addons would fail to install. `bcryptjs` is API-compatible and accepted by the assessment ("bcrypt or an equivalent").

## 2. Registration

`POST /api/auth/register` ([`03-api-reference.md`](./03-api-reference.md) §4).

Server algorithm (`auth.service.register`):

1. Body already validated by `registerSchema` (strict: unknown keys such as `role` → 400).
2. `email = email.trim().toLowerCase()`.
3. `passwordHash = await bcrypt.hash(password, rounds)`.
4. `INSERT INTO users (name, email, password_hash, role) VALUES (…, 'customer')` — role is **hard-coded**, never read from input.
5. On unique violation (`cause.code === '23505'`) → `AppErrors.conflict('An account with this email already exists', { resource:'user', field:'email' })`. Do not pre-check with a SELECT as the only guard (race condition); the DB constraint is the source of truth. A pre-check is allowed only as a friendlier fast path.
6. Return the public user shape (no hash).

Password policy (shared Zod schema, enforced on both sides): 8–72 characters (bcrypt truncates at 72 **bytes**), at least one letter and one digit. `confirmPassword` equality is checked by a Zod `.refine` and reported on the `confirmPassword` path.

Duplicate-email disclosure: the PDF explicitly requires "prevent duplicate email registrations" with a message, so registration reveals that an email exists. Mitigated by the auth rate limiter. Login errors never reveal which half was wrong.

## 3. Login

`POST /api/auth/login`.

1. Validate input; `email` normalised as above.
2. Look up user by email.
3. **Always run a bcrypt compare** — against a pre-computed dummy hash when the user doesn't exist — so response time doesn't reveal valid emails.
4. Failure → `AppErrors.unauthorized('Invalid email or password')`.
5. Success → `jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { algorithm: 'HS256', expiresIn })`.
6. Return `{ token, tokenType:'Bearer', expiresIn(seconds), user }`.

JWT payload contains **only** `sub`, `role`, `iat`, `exp`. No email, name, hash, or PII.

## 4. Logout

JWTs are stateless, so logout is a **client operation**:

1. `Logout` button → `auth.logout()`:
   - remove the token from storage,
   - `queryClient.clear()` (so no previous user's tickets remain in memory),
   - navigate to `/login`.
2. Any in-flight/next request without a token gets `401` → the global 401 handler redirects to `/login`.

Known limit: a stolen token stays valid until `exp`. Mitigations in place: short expiry, token never logged, redaction. Upgrade path (stretch): `jti` deny-list table checked in `authenticate`, or refresh tokens ([`14-decisions.md`](./14-decisions.md) D-05).

## 5. Middleware (backend — new, in `apps/support-api/src/middlewares/`)

### `authenticate`

1. Read `Authorization`; require the `Bearer <token>` scheme → else `401 UNAUTHORIZED` (`reason: 'missing_token'`).
2. `jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] })` (pin the algorithm; never accept `none`). Expired/invalid → `401` (`reason: 'invalid_token'|'expired'`; the message to the client is the same generic `"Invalid or expired token"`).
3. Load the user by `sub` (selecting `id, role` only). Missing → `401` (deleted users cannot keep using a token).
4. `req.user = { id, role }` (type already declared in `src/types/express.d.ts`; make `role` the union `'customer' | 'agent'`).
5. `appLogger.current().user({ id, role })` so the wide event is attributed.

### `authorize(...roles)`

`authorize('agent')` → if `req.user.role` is not in the list → `AppErrors.forbidden('You do not have permission to perform this action', { action: … })` → `403`. Must run **after** `authenticate`.

### `validate({ body?, query?, params? })`

Parses with Zod and on failure throws `AppErrors.validation('Validation failed', { issues })` where `issues = [{ path: 'email', message: '…' }]` (dot-joined path). Handlers read the result with `validated(req, schema)`, which returns the value checked by **that exact schema**, typed from it, and throws if the route never validated with it. Raw `req.body`/`req.query` are not used in controllers.

### Rate limiters (`middlewares/rateLimiters.ts`)

- `authLimiter` — 10 / 15 min / IP on register & login.
- `aiLimiter` — 20 / 5 min **keyed by `req.user.id`** (mounted after `authenticate`).
- Global limiter (already in `app.ts`) — 100 / 15 min / IP; consider raising it (an SPA dashboard makes many calls) to e.g. 300 so normal use is never throttled.
- All limiters use a handler that returns the standard envelope with `RATE_LIMITED` (the library default is plain text).
- `trust proxy` is `1` in production only; keep it so IP-keyed limits work behind one reverse proxy.

## 6. Authorization rules (RBAC + ownership)

Two layers, **both** required:

1. **Role gate** at the route: `authorize('agent')` for agent-only endpoints.
2. **Ownership/visibility predicate** inside the service for shared endpoints. Pattern:

```ts
// ticket.service.ts
const visibility = (user: AuthUser) =>
  user.role === 'agent' ? undefined : eq(tickets.customerId, user.id);

// list:    where(and(visibility(user), ...filters))
// by id:   where(and(eq(tickets.id, id), visibility(user)))   → no row ⇒ NotFound (404), not Forbidden
```

Never fetch by id first and compare later in controller code; fold the predicate into the query so a foreign row is never even loaded. The same helper guards messages, attachments, and AI ticket-mode calls. The complete permission table is in [`09-business-logic.md`](./09-business-logic.md) §3 and [`03-api-reference.md`](./03-api-reference.md) §9.

Mass-assignment protection: update/create bodies are parsed with **strict** Zod objects built per role; `customerId`, `status` (on create), `id`, timestamps can never be client-supplied.

## 7. Frontend auth

Details in [`06-frontend-guide.md`](./06-frontend-guide.md) §5. Summary:

- Token stored in `localStorage` under `support.token` (decision D-04: simplest thing that works with a Bearer API and Postman; httpOnly cookie is the hardening path).
- Because the token is script-readable, XSS is the main risk → React escapes by default; **forbidden**: `dangerouslySetInnerHTML`, rendering AI/user text as HTML/markdown-with-HTML, `eval`. Helmet sets a baseline CSP header on the API; the SPA host should add a CSP (`default-src 'self'`) in production.
- Route guards (`beforeLoad`) are **UX only**; the API is the real enforcement. Never rely on hiding a button.
- A global 401 handler (in the API client) clears auth state and redirects to `/login?redirect=<path>` (except for the login/register calls themselves).

## 8. Security checklist (maps to PDF §6 — tick during review)

| ID    | Requirement                 | How it is met                                                                                                                                                  |
| ----- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-1 | bcrypt hashing              | `bcryptjs` cost 12; hash only in `utils/password.ts`                                                                                                           |
| SEC-2 | Protected APIs require auth | `authenticate` mounted on every router except auth + health; add a test that iterates protected routes without a token → 401                                   |
| SEC-3 | RBAC                        | `authorize()` + service predicates; matrix tests per role                                                                                                      |
| SEC-4 | No cross-customer access    | visibility predicate in queries; tests: customer B gets 404 for customer A's ticket on GET/PUT/DELETE/messages/attachments                                     |
| SEC-5 | Input validation            | Zod on body/query/params for every route; strict objects; UUID params; length caps; file allow-list                                                            |
| SEC-6 | Secrets in env              | t3-env schema (`JWT_SECRET` ≥ 32 chars required, `DATABASE_URL`, `MODEL_API_KEY`) ; `.env` git-ignored; `.env.example` has placeholders only                   |
| SEC-7 | AI output validated         | Zod schemas + enum/length/grounding checks before store/return ([`08-ai-integration.md`](./08-ai-integration.md) §6)                                           |
| SEC-8 | No sensitive error info     | central handler masks 5xx messages, no stack outside dev, no SQL, no upstream bodies; logger redacts `password`, `token`, `authorization`, `cookie`, `apiKey`… |

Additional hardening (do these, they're cheap):

- `helmet()` (present), `x-powered-by` disabled (present), CORS locked to `CLIENT_URL` (present).
- Reduce `express.json({ limit })` from `10mb` to `100kb` — attachments go directly to Vercel Blob (client token flow) or through the bounded in-memory multipart middleware, not JSON.
- Uploads: allow-list MIME **and** extension, random stored names, size cap 5 MB, never serve from a static directory, download only through the authorized endpoint with `Content-Disposition: attachment`.
- Idempotency records store an HMAC of the request, keyed with a server secret, never the body: a registration body holds a password.
- The chatbot's ticket lookups are read-only and take the customer from the session. The model can't name another customer, and the queries behind them already leave out internal notes.
- Search input: escape `%` and `_` before `ILIKE`; always parameterised queries (Drizzle) — no string-built SQL.
- `JWT_SECRET`: ≥ 32 random chars; app refuses to boot otherwise. Generate with `openssl rand -base64 48`.
- Seed script and demo credentials: development only; refuse in production.
- Don't log: bodies, `Authorization`, ticket text, prompts, AI outputs. Log ids, counts, durations, model names, token usage.
- Dependencies: no unmaintained auth libraries; pin through the catalog; run `pnpm audit` before submission.
