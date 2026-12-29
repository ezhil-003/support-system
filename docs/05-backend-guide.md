# 05 — Backend guide (`apps/support-api`)

Express 5 · TypeScript (strict, ESM, `module: NodeNext`) · Zod · Drizzle · wide-event logging. Dev server: `tsx watch src/server.ts` on `:4000`.

## 1. What exists vs what to add

```
src/
├── app.ts                  EXISTS  createApp(): middleware order, mounts router at /api/v1 → change to /api
├── server.ts               EXISTS  startServer(): DB init, listen, graceful shutdown (exported for tests)
├── config/
│   ├── environment.ts      EXISTS  t3-env schema → ADD JWT_*, BCRYPT_ROUNDS, AI_*, UPLOAD_*; make DATABASE_URL required
│   └── constants.ts        EXISTS  → ADD 403/409/429/502/503 + ticket/AI limits
├── routes/
│   ├── index.ts            EXISTS  /health + mounts → mount auth, tickets, ai, agents
│   ├── auth.routes.ts      NEW
│   ├── ticket.routes.ts    NEW
│   ├── ai.routes.ts        NEW
│   ├── agent.routes.ts     NEW
│   └── user.routes.ts      DELETE (placeholder returning hardcoded users)
├── controllers/            NEW  auth / ticket / ai / agent  (+ index.ts barrels)  — delete user.controller.ts
├── services/               NEW  auth / ticket / message / attachment / ai / knowledge-base / agent — delete user.service.ts
├── ai/                     NEW  see §6 and 08-ai-integration.md
├── knowledge/              NEW  OKF bundle loader + context strategies (code) — see 15-knowledge-okf.md §4
├── scripts/                NEW  kb-lint.ts, kb-sync.ts (run via `pnpm kb:lint` / `pnpm kb:sync`)
├── middlewares/
│   ├── errorHandler.ts     EXISTS → harden (10-error-handling.md §5)
│   ├── notFoundHandler.ts  EXISTS
│   ├── asyncHandler.ts     EXISTS  unnecessary on Express 5 (rejected promises are forwarded) → delete, don't use
│   ├── authenticate.ts     NEW
│   ├── authorize.ts        NEW
│   ├── validate.ts         NEW
│   ├── upload.ts           NEW   multer config (memory or disk), file filter
│   └── rateLimiters.ts     NEW
├── models/                 EXISTS (only IUser placeholder) → delete; row types come from @support-system/db ($inferSelect)
├── types/                  EXISTS  express.d.ts (req.user) → role: 'customer' | 'agent'
├── utils/
│   ├── db.ts logger.ts     EXISTS  database / appLogger singletons
│   ├── ApiError.ts         EXISTS  DELETE — use AppErrors from @support-system/result
│   ├── jwt.ts              NEW     sign/verify wrappers
│   ├── password.ts         NEW     hash/compare + dummy hash
│   ├── pagination.ts       NEW     parse page/limit, build meta
│   └── result.ts           NEW     unwrapOrThrow(result)
└── *.test.ts               tests colocated (app.test.ts exists)
```

Dependencies to add to `apps/support-api`: `bcryptjs`, `jsonwebtoken` (+ `@types/…`), `multer` (+ `@types/multer`), `ai`, `@ai-sdk/openai-compatible`, `yaml`, and `@support-system/contracts` (workspace). Put shared versions in the pnpm `catalog:` if more than one package uses them.

## 2. Request pipeline (order matters; already set in `app.ts`)

shutting-down gate → wide-event logger → helmet → compression → global rate limit → CORS → body parsers → **`/api` router** → `notFoundHandler` → `errorHandler`.

Changes to `app.ts`: mount at `/api`; rate-limit skip path `/api/health`; `express.json({ limit: '100kb' })`.

Route modules compose per-route middleware explicitly so the policy is readable in one place:

```ts
// ticket.routes.ts
const router = Router();
router.use(authenticate); // everything below needs a valid token
router.get('/stats', authorize('agent'), ticketController.stats); // before '/:id'!
router.post(
  '/',
  authorize('customer'),
  upload.single('attachment'),
  validate({ body: createTicketSchema }),
  ticketController.create,
);
router.get(
  '/',
  validate({ query: listTicketsQuerySchema }),
  ticketController.list,
);
router.get('/:id', validate({ params: idParamSchema }), ticketController.get);
router.put(
  '/:id',
  validate({ params: idParamSchema }),
  ticketController.update,
); // body schema chosen by role inside controller/service
router.delete(
  '/:id',
  validate({ params: idParamSchema }),
  ticketController.remove,
);
router.post(
  '/:id/messages',
  validate({ params: idParamSchema, body: createMessageSchema }),
  messageController.create,
);
router.get(
  '/:id/attachments/:attachmentId',
  validate({ params: attachmentParamsSchema }),
  attachmentController.download,
);
```

## 3. Layer conventions

### Controllers

Thin. Pattern:

```ts
export const create = async (req: Request, res: Response) => {
  const ticket = unwrapOrThrow(
    await ticketService.create(req.user!, input, file),
  );
  res
    .status(Constants.HTTP_STATUS.CREATED)
    .json({ success: true, data: { ticket } });
};
```

- Express 5 forwards thrown/rejected errors to `errorHandler` — **no try/catch, no `asyncHandler`, no `next(err)`** (the existing `user.controller.ts` does it the old way; don't copy it).
- Add business context to the wide event: `appLogger.current().business('ticket', { id, status })` (ids/counts only).
- Always the envelope: `{ success: true, data, meta? }`.

### Services

- Pure of HTTP: take `(actor: { id; role }, input)`, return `Promise<Result<T, AppError>>`.
- Compose with `@support-system/result` (`ok`, `err`, `AppErrors`, `result()` fluent builder is available but plain `ok/err` + `if (r.isErr()) return r` is perfectly fine and more readable).
- DB access only through `database.query(fn, 'tickets.list')` / `database.tx(fn, 'tickets.create')` (returns `Result<_, DatabaseError>`), mapped to domain errors where meaningful (23505 → Conflict).
- Authorization-by-ownership lives here (see [`04-auth-and-security.md`](./04-auth-and-security.md) §6).
- Return DTOs shaped for the actor (customers get the reduced shape). Do the shaping in a `toTicketDto(row, actor)` function in one place — never sprinkle `if (role)` through controllers.

### `unwrapOrThrow` (`utils/result.ts`)

```ts
export function unwrapOrThrow<T, E>(r: Result<T, E>): T {
  if (r.isErr()) throw r.error;
  return r.value;
}
```

### Validation

Schemas come from `@support-system/contracts` (shared with the SPA). Server-only schemas (query parsing with coercion, multipart quirks) may live in `src/validators/`. Rules:

- `z.strictObject` for write bodies.
- Trim strings (`z.string().trim()`), lower-case emails (`.toLowerCase()`).
- `z.uuid()` for ids; `z.coerce.number().int()` for `page/limit` with defaults and caps from `Constants.PAGINATION`.
- Multipart fields arrive as strings; the schema must coerce/enum them. `multer` populates `req.body` and `req.file`; `validate` runs after `upload`.

### Models

There is no model layer. Row types: `import type { UserRow } from '@support-system/db'`. API DTO types: from `@support-system/contracts`.

## 4. Error handling in code

```ts
return err(AppErrors.notFound('Ticket', id)); // 404
return err(AppErrors.forbidden('Only agents can …')); // 403
return err(
  AppErrors.conflict('An account with this email already exists', {
    resource: 'user',
    field: 'email',
  }),
);
return err(
  AppErrors.validation('Validation failed', {
    issues: [{ path: 'assignedAgentId', message: 'Not an agent' }],
  }),
);
return err(
  AppErrors.externalService('ai', 'AI provider unavailable', {
    statusCode: 503,
    cause,
  }),
);
```

Rules, codes and response shape: [`10-error-handling.md`](./10-error-handling.md). Never `throw new Error('…')` for expected conditions, never `res.status(400).json(...)` by hand.

## 5. Logging

`appLogger` (wide events): one event per request is created by `appLogger.middleware()` and emitted on response finish. Enrich it, don't spam it.

```ts
appLogger.current().user({ id, role }); // done in authenticate
appLogger
  .current()
  .business('ticket', { id, action: 'assign', assignee: agentId });
appLogger.current().business('ai', {
  feature: 'classify',
  model,
  latency_ms,
  input_tokens,
  output_tokens,
  outcome: 'ok',
});
```

- Background work (AI classification after the response) happens **after** the request event is emitted → create its own event: `appLogger.wide('ai.classify.background').business(...).emit()`.
- Levels are only `info` and `error`. Errors flow through `.error(err)`; the error handler already attaches `.status()`.
- Redaction paths already cover password/token/authorization/cookie/apiKey. Don't rely on it — don't pass secrets in.
- Use `appLogger`, never `console.*`.

## 6. AI module layout (`src/ai/`)

```
ai/
├── provider.ts            interface AiProvider { completeJson<T>(…), completeText(…) }  (provider-agnostic)
├── openai-compatible.provider.ts  Vercel AI SDK: forced tool call + JSON-in-text fallback, deadline/retry/error mapping
├── prompts/               classify.ts, reply.ts, chat.ts  → exported builders returning {system, user}
├── schemas.ts             Zod output schemas (or in contracts if the SPA needs types)
├── (no retrieval.ts)      knowledge comes from src/knowledge (OKF bundle in context), see 15-knowledge-okf.md
└── ai.service.ts          classifyTicket / generateReply / answerQuestion → Result<…>
```

Behaviour, prompts and failure handling: [`08-ai-integration.md`](./08-ai-integration.md).

## 7. Background tasks — important gotcha

`server.ts` registers `unhandledRejection`/`uncaughtException` handlers that **shut the server down**. A fire-and-forget promise that rejects will therefore kill the API. Every background task must be wrapped:

```ts
function runInBackground(name: string, task: () => Promise<unknown>) {
  void task().catch((cause) =>
    appLogger
      .wide(`background.${name}`)
      .error(AppErrors.internal(`${name} failed`, cause))
      .emit('error'),
  );
}
```

## 8. Attachments

- `multer` with **disk storage** to `UPLOAD_DIR`, `limits: { fileSize: 5 * 1024 * 1024, files: 1 }`, `fileFilter` checking MIME + extension allow-list.
- Rename to `${uuid}${ext}`; record `original_name` (sanitised: strip path separators/control chars, cap length) in DB.
- If the DB transaction fails after the file was written, delete the file (cleanup in a `finally`/catch).
- Download: look up attachment joined to a ticket the actor can see, then `res.download`/stream with `Content-Disposition: attachment`.
- Make multer errors (`LIMIT_FILE_SIZE`, filter rejection) become `ValidationError` (`field: 'attachment'`).
- `uploads/` must be in `.gitignore`.

## 9. Config

Add to `config/environment.ts` (names in [`11-environment-and-setup.md`](./11-environment-and-setup.md)). Use `z.coerce` for numbers, `.min(32)` on `JWT_SECRET`, make `DATABASE_URL` **required** outside `test`. `config/environment.ts` loads `dotenv` itself (`import 'dotenv/config'`) from the process CWD (`apps/support-api/` when started via pnpm filters).

## 10. Import rules & gotchas

- Backend imports use the `.js` suffix even for `.ts` sources: `import { x } from '@/services/ticket.service.js'`.
- `@/` alias works under `tsx` (dev), Vitest (aliased in `vitest.config.ts`) and the build (`tsc-alias`). Don't introduce other aliases.
- Packages are consumed from `dist` → `pnpm build:packages` after editing `packages/*`.
- Express 5 differences: `req.query` is read-only; wildcard routes need names (`/*splat`); async errors are auto-forwarded; `app.router` is built in. Don't use Express 4 idioms from older tutorials.
- Route order: static paths (`/stats`) before parameterised (`/:id`).
- Dates: use `new Date()` objects with Drizzle timestamps; serialise with `toISOString()` in DTOs (JSON does this automatically for `Date`).

## 11. Adding an endpoint — checklist

1. Add/adjust the contract in `docs/03-api-reference.md` and Zod schemas in `packages/contracts` (rebuild).
2. Route file: middleware chain (`authenticate`, `authorize`, `validate`, limiter).
3. Controller: 5–10 lines.
4. Service: rules + ownership predicate + `Result`.
5. Tests: happy path, validation failure, 401, 403 (wrong role), 404 (not owner), business rule edge cases.
6. Wide-event `business(...)` context.
7. `pnpm lint && pnpm test && pnpm build`.
