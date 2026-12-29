# 10 — Error handling

Goal: every failure produces a **predictable HTTP status, a stable machine-readable code, and a safe human message** — without leaking internals (PDF SEC-8, BE-X4, BE-X5).

## 1. Error model (`@support-system/result`)

All expected failures are `AppError`s (tagged errors from `better-result`), created via `AppErrors.*`:

| Factory                                                            | Class                  | `code`                   | HTTP | Use for                                                                              |
| ------------------------------------------------------------------ | ---------------------- | ------------------------ | ---- | ------------------------------------------------------------------------------------ |
| `AppErrors.validation(msg, { field?, issues? })`                   | `ValidationError`      | `VALIDATION_ERROR`       | 400  | bad input, bad file, invalid assignee                                                |
| `AppErrors.unauthorized(msg?, reason?)`                            | `UnauthorizedError`    | `UNAUTHORIZED`           | 401  | no/invalid/expired token, bad credentials                                            |
| `AppErrors.forbidden(msg?, { resource?, action? })`                | `ForbiddenError`       | `FORBIDDEN`              | 403  | role/action not permitted                                                            |
| `AppErrors.notFound(resource, id?, msg?)`                          | `NotFoundError`        | `NOT_FOUND`              | 404  | missing resource **or not visible to caller**                                        |
| `AppErrors.conflict(msg, { resource?, field? })`                   | `ConflictError`        | `CONFLICT`               | 409  | duplicate email; ticket changed since it was opened; key reused with another payload |
| `AppErrors.database(msg, { operation?, cause? })`                  | `DatabaseError`        | `DATABASE_ERROR`         | 500  | DB failure (from `database.query/tx`)                                                |
| `AppErrors.externalService(service, msg, { statusCode?, cause? })` | `ExternalServiceError` | `EXTERNAL_SERVICE_ERROR` | 502  | AI provider failure/unusable output                                                  |
| `AppErrors.internal(msg?, cause?)`                                 | `InternalError`        | `INTERNAL_ERROR`         | 500  | bugs, anything else                                                                  |
| **to add:** `AppErrors.rateLimited(msg?, { retryAfterSeconds? })`  | `RateLimitedError`     | `RATE_LIMITED`           | 429  | our limiter / upstream AI 429                                                        |

### Adding `RateLimitedError` (required change in `packages/result/src/errors.ts`)

Copy the pattern of an existing class (`TaggedError('RateLimitedError')<{ message: string; retryAfterSeconds?: number }>`, `code = 'RATE_LIMITED'`, `httpStatus = 429`), add it to the `ErrorCode` and `AppError` unions, `isAppError`, `toLogPayload` context (`retry_after_seconds`), the `AppErrors` factory, and re-export from `index.ts`. Add tests to `packages/result/src/index.test.ts`. Rebuild packages.

## 2. Where errors are produced and handled

```
service ──return err(AppErrors.x(...))──▶ controller: unwrapOrThrow(...) ──throw──▶ Express 5 ──▶ errorHandler
middleware (authenticate/authorize/validate/upload) ──throw AppErrors.x──────────────────────────▶ errorHandler
unknown bug / library error (throw new TypeError…) ──────────────────────────────────────────────▶ errorHandler → 500
routes with no match ──▶ notFoundHandler ──▶ AppErrors.notFound ──▶ errorHandler
```

Rules:

- **Expected failure ⇒ return/throw an `AppError`.** Never `res.status(x).json(...)` by hand in controllers or services.
- **Services return `Result`; they don't throw** for expected cases. Unexpected exceptions bubble up and become `500`s.
- **Never swallow** errors silently. If you catch, either map to an `AppError` (keep `cause`) or log and rethrow.
- Background tasks catch everything ([`05-backend-guide.md`](./05-backend-guide.md) §7).
- Database errors keep the original driver error as `cause` (logged, never returned).

## 3. Response contract

```json
{
  "success": false,
  "error": { "code": "NOT_FOUND", "message": "Ticket not found", "details": [] }
}
```

- `code`: one of the table above (+ `SERVICE_UNAVAILABLE` from the shutdown gate).
- `message`: safe for end users.
- `details`: only for `VALIDATION_ERROR` → `[{ path, message }]` (path = dot path like `email` or `body.confirmPassword` → send without the `body.` prefix).
- `stack`: only when `NODE_ENV === 'development'` (already implemented).
- Headers: `Retry-After` for `RATE_LIMITED` when known.

## 4. What never goes into a response

passwords/hashes, JWTs, `Authorization` header values, env vars, SQL text, table/column names, file-system paths, stack traces (outside dev), raw upstream (AI provider) error bodies, other users' data.

## 5. Current `errorHandler` — known gaps to fix (`middlewares/errorHandler.ts`)

The scaffold handler maps status and code correctly for `AppError`s but:

| #   | Gap                                                                                                                              | Fix                                                                                                                                                                                                                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Returns `payload.message` for **every** error, including unknown `Error`s (`"Cannot read properties of undefined…"`) and `500`s  | If `status >= 500`: respond `"Internal Server Error"` (or a fixed per-code message) in every environment except development; keep the real message in the log only                                                                                                                     |
| 2   | Validation `issues` aren't returned                                                                                              | When the error is a `ValidationError` with `issues`, add `error.details = issues`                                                                                                                                                                                                      |
| 3   | Non-`AppError` errors with a `statusCode`/`status` (e.g., `body-parser` malformed JSON → 400) still get `code: 'INTERNAL_ERROR'` | Detect `SyntaxError` with `type === 'entity.parse.failed'` → `VALIDATION_ERROR` "Malformed JSON body"; `entity.too.large` → 400 "Request body too large"; upload middleware errors → `VALIDATION_ERROR`; Vercel Blob errors → `EXTERNAL_SERVICE_ERROR` / `RATE_LIMITED`; otherwise 500 |
| 4   | No `Retry-After` for 429                                                                                                         | set header from `RateLimitedError.retryAfterSeconds`                                                                                                                                                                                                                                   |
| 5   | Response sent even if headers already sent                                                                                       | `if (res.headersSent) return next(err)`                                                                                                                                                                                                                                                |
| 6   | express-rate-limit's default 429 is plain text                                                                                   | provide `handler` that calls `next(AppErrors.rateLimited(...))`                                                                                                                                                                                                                        |

Keep the contract: **no behaviour change for existing 4xx `AppError`s.** Add tests in `app.test.ts` style (supertest-free: use `startServer({ port: 0, registerProcessHandlers: false, exitOnShutdown: false })` + `fetch`).

## 6. Frontend error UX

`lib/api/errors.ts`:

```ts
class ApiError extends Error {
  status: number;
  code: string;
  details?: { path: string; message: string }[];
}
```

| Situation                                 | UX                                                                                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `VALIDATION_ERROR` with `details`         | map to field errors; focus first                                                                                                       |
| `UNAUTHORIZED` on login                   | form alert "Invalid email or password"                                                                                                 |
| `UNAUTHORIZED` elsewhere                  | client clears auth, redirects to `/login?redirect=…`, shows "Your session expired"                                                     |
| `FORBIDDEN`                               | toast "You don't have permission to do that" (and the control shouldn't have been visible)                                             |
| `NOT_FOUND` on a detail page              | "We couldn't find that ticket" screen                                                                                                  |
| `CONFLICT`                                | field error from `details` (email)                                                                                                     |
| `RATE_LIMITED`                            | toast "Too many requests — try again in N seconds" (use `Retry-After` if present); disable AI buttons until then                       |
| `EXTERNAL_SERVICE_ERROR` (AI)             | inline message in the AI panel/chat bubble: "The AI assistant is unavailable right now. You can still reply manually." + Retry         |
| `INTERNAL_ERROR` / `DATABASE_ERROR` / 5xx | toast "Something went wrong on our side. Please try again."; show request id if available (`x-request-id` response header) for support |
| `NETWORK_ERROR` (`status 0`)              | "Can't reach the server. Check your connection." + Retry                                                                               |

Display rules: never show `error.code` or raw `message` from 5xx; show server `message` for 4xx only when it is a deliberate user-facing string (validation/conflict/forbidden messages are). Render errors with `role="alert"`.

The API sets `x-request-id` on every response (logger middleware); expose it in `Access-Control-Expose-Headers` if the SPA needs to read it (`cors({ exposedHeaders: ['x-request-id', 'retry-after'] })`).

## 7. Logging of errors

- The error handler calls `appLogger.current().error(err).status(status)` → emitted once with the request's wide event (level `error` for 5xx, `warn` for 4xx).
- Include `cause` (stack) in logs; never in responses.
- Expected 4xx (validation, 401, 404) should not page anyone: they are `warn` in the wide event, with `error.code` for filtering.

## 8. Test matrix (minimum)

Each of these has a test asserting **status, `error.code`, and absence of sensitive strings**: malformed JSON · validation failure with details · missing token · bad token · wrong role · foreign ticket · duplicate email · unknown route · thrown unexpected `Error` (message masked) · DB failure (mocked, message masked) · AI provider 429/5xx/invalid output · rate-limited response shape.
