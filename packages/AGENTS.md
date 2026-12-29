# AGENTS.md — `packages/*`

Shared workspace libraries. Read the root [`AGENTS.md`](../AGENTS.md) first.

| Package                             | Purpose                                                                                                        | Consumers       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------- |
| `@support-system/result`            | `AppError` classes, `AppErrors` factory, `httpStatusOf`, `toLogPayload`, `Result` re-exports (`better-result`) | api, db, logger |
| `@support-system/logger`            | Pino + OTel wide-event logger, redaction, Express middleware                                                   | api             |
| `@support-system/db`                | Drizzle schema, `pg` pool, `query()`/`tx()` returning `Result`, migrations, seed                               | api             |
| `@support-system/contracts` _(new)_ | Zod schemas + enum tuples shared by API validation, DB enums and panel forms                                   | api, db, panel  |

## Rules

- **Each package is consumed from `dist/`.** After any change: `pnpm build:packages` (or `tsc --watch` in the package). Apps will not see source changes otherwise.
- Packages are ESM (`"type": "module"`); relative imports use the `.js` suffix.
- Dependency direction: `contracts` ← `db` ← `api`; `result` ← `logger`/`db`/`api`; the **panel may import only `contracts`**. No cycles.
- `contracts` has no runtime dependency except `zod`. No Node-only APIs there (it runs in the browser).
- `contracts` and `result` declare `"sideEffects": false` so the panel's bundler can drop what it doesn't use. Keep their modules free of import-time work (no listeners, no globals, no reading env). The other packages (`env` loads `.env`, `logger` and `db` set things up) are Node-only, are not bundled, and must **not** claim it.
- `db`: never put business logic here; schema, connection helpers, migrations, seed only. Migrations live in `packages/db/drizzle/` and are committed; never edit a committed migration.
- `result`: keep the error table in sync with [`docs/10-error-handling.md`](../docs/10-error-handling.md); add tests for every new error class.
- `logger`: don't weaken `DEFAULT_REDACT_PATHS`.
- Every package keeps its colocated `*.test.ts` and a `vitest.config.ts` project entry in the repo root config.

## Adding `packages/contracts` (checklist)

1. Copy `packages/result/package.json` + `tsconfig.json` shape; name `@support-system/contracts`; dependency `zod: "catalog:"`.
2. `src/enums.ts` (tuples + types), `src/auth.ts`, `src/tickets.ts`, `src/messages.ts`, `src/ai.ts`, `src/index.ts`.
3. Register a `contracts` project in the root `vitest.config.ts`.
4. Add `workspace:*` dependencies in `support-api`, `support-panel`, `@support-system/db`.
5. `pnpm install && pnpm build:packages`.
