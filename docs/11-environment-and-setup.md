# 11 — Environment & setup

## 1. Prerequisites

- Node.js 24 (the workspace uses `@types/node@24`; any current LTS/Current that satisfies the dependencies works)
- pnpm 12 (`packageManager` is pinned to `pnpm@12.11.2`; use Corepack: `corepack enable`)
- PostgreSQL 15+ (local install **or** the Docker one-liner below)
- A Gemini API key (`GEMINI_API_KEY`, Google AI Studio) to call Gemma 4 — optional for everything except AI features

## 2. First-time setup

```bash
pnpm install

# 1) Database (Docker option)
docker run --name support-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=support_system \
  -p 5432:5432 -d postgres:17
#   (or use the docker-compose.yml described in §6)

# 2) Backend env
cp apps/support-api/.env.example apps/support-api/.env
#   edit: DATABASE_URL, JWT_SECRET, GEMINI_API_KEY

# 3) Frontend env
cp apps/support-panel/.env.example apps/support-panel/.env

# 4) Build shared packages (apps consume packages/*/dist)
pnpm build:packages

# 5) Create tables
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/support_system
pnpm db:migrate
pnpm db:seed          # demo agents, customers, sample tickets (dev only)
pnpm kb:lint && pnpm kb:sync   # validate the OKF knowledge bundle and project it into knowledge_base

# 6) Run
pnpm dev              # API http://localhost:4000 , panel http://localhost:3000
```

Why step 5 needs `export`: `drizzle-kit` reads `process.env.DATABASE_URL` and does not load `.env` files. (Improvement task: make `packages/db` load it — see [`13-implementation-plan.md`](./13-implementation-plan.md) Phase 0.)

Health check: `curl localhost:4000/api/health` → `{"status":"OK","database":{"status":"connected",…}}`.

Demo accounts (created by seed; **development only**; the script prints the shared password and the README documents it):

| Role     | Email                                              |
| -------- | -------------------------------------------------- |
| Agent    | `agent1@support.test`, `agent2@support.test`       |
| Customer | `customer1@support.test`, `customer2@support.test` |

## 3. Environment variables

### 3.1 Single Root `.env` — validated by `@support-system/env` (`packages/env`)

All server/CLI workspaces (`support-api`, `@support-system/db`) load the single repository-root `.env` via `@support-system/env` (`t3-env` + Zod). `support-panel` reads `VITE_*` variables from the same root `.env` (`envDir: '../..'` in `vite.config.ts`). Canonical database variable name: **`DB_URL`** (and optional `TEST_DB_URL` for isolated test runs). See root `.env.example` for the complete list.

| Variable                                        |                 Req?                 | Default                 | Notes                                                                               |
| ----------------------------------------------- | :----------------------------------: | ----------------------- | ----------------------------------------------------------------------------------- |
| `NODE_ENV`                                      |                                      | `development`           | `development` \| `production` \| `test`                                             |
| `PORT`                                          |                                      | `4000`                  |                                                                                     |
| `HOST`                                          |                                      | `localhost`             | use `0.0.0.0` in containers                                                         |
| `CLIENT_URL`                                    |                                      | `http://localhost:3000` | the **only** allowed CORS origin                                                    |
| `LOG_LEVEL`                                     |                                      | `info`                  | `info` \| `error`                                                                   |
| `SERVICE_NAME` / `SERVICE_VERSION`              |                                      | `support-api` / `1.0.0` | log resource attributes                                                             |
| `COMMIT_SHA` / `REGION` / `INSTANCE_ID`         |                                      | —                       | optional log attributes                                                             |
| `DATABASE_URL`                                  | **✔** (make required outside `test`) | —                       | `postgresql://user:pass@host:5432/db`                                               |
| `JWT_SECRET`                                    |                **✔**                 | —                       | ≥ 32 chars; `openssl rand -base64 48`                                               |
| `JWT_EXPIRES_IN`                                |                                      | `8h`                    | any `jsonwebtoken` duration                                                         |
| `BCRYPT_ROUNDS`                                 |                                      | `12`                    | 10–14; tests may use 4                                                              |
| `AI_ENABLED`                                    |                                      | `true`                  | `false` disables AI features cleanly                                                |
| `AI_PROVIDER`                                   |                                      | `gemini`                | `gemini` (Gemini API); `openai-compatible` (local Ollama/vLLM) is a stretch adapter |
| `GEMINI_API_KEY`                                |                for AI                | —                       | Google AI Studio key; never log, never commit                                       |
| `AI_MODEL`                                      |                                      | `gemma-4-26b-a4b-it`    | one model for all AI features (verify id in Gemini API docs)                        |
| `AI_BASE_URL`                                   |     only for `openai-compatible`     | —                       | e.g. `http://localhost:11434/v1`                                                    |
| `AI_TIMEOUT_MS`                                 |                                      | `20000`                 | per provider call                                                                   |
| `AI_RATE_LIMIT_MAX` / `AI_RATE_LIMIT_WINDOW_MS` |                                      | `20` / `300000`         | per-user limiter (the free Gemini tier also rate-limits upstream)                   |
| `KB_DIR`                                        |                                      | `./knowledge`           | OKF bundle root (relative to `apps/support-api`)                                    |
| `KB_STRATEGY`                                   |                                      | `auto`                  | `auto` \| `full` \| `index` — [`15-knowledge-okf.md`](./15-knowledge-okf.md) §5     |
| `KB_CONTEXT_BUDGET_TOKENS`                      |                                      | `16000`                 | max estimated knowledge tokens per prompt                                           |
| `KB_WATCH`                                      |                                      | `false`                 | dev-only bundle hot reload                                                          |
| `UPLOAD_DIR`                                    |                                      | `./uploads`             | relative to `apps/support-api`                                                      |
| `MAX_UPLOAD_BYTES`                              |                                      | `5242880`               | 5 MB                                                                                |

The checked-in `.env.example` currently lists only the scaffold variables; **extend it** with the rows above (placeholders only, never real secrets) when you add them to `environment.ts` — keep the two in sync.

### 3.2 Frontend — `apps/support-panel/.env`

| Variable         | Default                 | Notes                                 |
| ---------------- | ----------------------- | ------------------------------------- |
| `VITE_API_URL`   | `http://localhost:4000` | API origin; the client appends `/api` |
| `VITE_APP_TITLE` | —                       | optional document title base          |

Only `VITE_`-prefixed variables reach the browser. **Never put a secret in a `VITE_` variable.**

### 3.3 Rules

- `.env` and `.env.local` are git-ignored; only `.env.example` files are committed.
- Production/CI inject real values via the host's secret store.
- Config is validated at boot; a missing/invalid variable aborts startup with a clear message (t3-env).

## 4. Scripts reference

See the table in [`../AGENTS.md`](../AGENTS.md) §6 and the root `package.json`. Additions expected:

| Script                                 | Location             | Purpose                                                           |
| -------------------------------------- | -------------------- | ----------------------------------------------------------------- |
| `db:seed`                              | root + `packages/db` | run `tsx src/seed.ts` (idempotent; refuses `NODE_ENV=production`) |
| `kb:lint`                              | root → `support-api` | validate the OKF bundle, print token estimate and strategy        |
| `kb:sync`                              | root → `support-api` | upsert bundle → `knowledge_base` table                            |
| `test:api` etc. (optional)             | root                 | `vitest run --project support-api`                                |
| `docker:up` / `docker:down` (optional) | root                 | compose helpers                                                   |

## 5. Test database

Integration tests need a real Postgres (don't mock the DB for authorization tests). Use a separate database, e.g. `support_system_test`:

```bash
createdb support_system_test   # or via docker exec
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/support_system_test pnpm db:migrate
```

Tests read `TEST_DATABASE_URL` (fallback: skip DB suites with a clear message). Each suite truncates tables in `beforeEach` or uses unique emails. Details: [`12-testing-and-quality.md`](./12-testing-and-quality.md).

## 6. Docker (recommended for dev DB; full deployment is stretch ST-6)

`docker-compose.yml` (new, repo root) — development database:

```yaml
services:
  db:
    image: postgres:17
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: support_system
    ports: ['5432:5432']
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U postgres']
      interval: 5s
      retries: 10
volumes:
  pgdata:
```

Full-stack deployment (ST-6, optional): multi-stage `Dockerfile` for the API (`pnpm install --frozen-lockfile`, `pnpm build`, run `node dist/server.js`, non-root user, `HOST=0.0.0.0`, volume for `UPLOAD_DIR`), static build of the panel served by nginx (SPA fallback to `index.html`, `VITE_API_URL` baked at build time), and compose services `db`, `api`, `web` with a one-shot `migrate` step. Never bake secrets into images.

## 7. Production build / deploy notes

```bash
pnpm build                       # packages → apps
pnpm --filter support-api start  # node --enable-source-maps dist/server.js
# panel: apps/support-panel/dist/ is a static site (host anywhere; configure SPA fallback)
```

- Set `NODE_ENV=production`, `CLIENT_URL=<panel origin>`, strong `JWT_SECRET`, real `DATABASE_URL`; run `pnpm db:migrate` as a release step (never `db:push`).
- `trust proxy` is enabled (1 hop) in production so rate limits see the client IP behind a proxy.
- Panel and API on different origins → CORS already allows `CLIENT_URL` (Bearer token, so no cookie/SameSite issues).
- Seed script must not be run against production (it refuses).
- Hosting suggestions (free tiers): API on Render/Railway/Fly, Postgres on Neon/Supabase/Railway, panel on Vercel/Netlify/Cloudflare Pages. Attachments need a persistent disk or object storage — note this limitation in README if deployed on ephemeral disk.

## 8. Troubleshooting

| Symptom                                                  | Cause / fix                                                                                                                  |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| API change in a `packages/*` module not visible          | forgot `pnpm build:packages`                                                                                                 |
| `DATABASE_URL`-related boot failure                      | variable missing/invalid in `apps/support-api/.env`                                                                          |
| `drizzle-kit` "url is required"/connects to empty string | `DATABASE_URL` not exported in that shell                                                                                    |
| Browser "CORS error"                                     | panel isn't on `CLIENT_URL` origin/port (`http://localhost:3000`)                                                            |
| `429` while developing                                   | global limiter; raise `max` in dev or restart the process                                                                    |
| `pnpm install` refuses a very new package                | `minimumReleaseAge` policy — choose an older version, don't disable it                                                       |
| Native module build error                                | use pure-JS alternative (`bcryptjs`), native builds are blocked by `allowBuilds`                                             |
| Route not found after adding a panel route               | save the file / run `pnpm --filter support-panel generate-routes`                                                            |
| AI endpoints return 502 "not configured"                 | `GEMINI_API_KEY` missing or `AI_ENABLED=false`                                                                               |
| AI calls fail with 429 quickly                           | Gemini free-tier quota; wait, or lower usage / use a paid key; the API already retries with backoff                          |
| Chatbot always answers the fallback                      | bundle failed to load (check boot log `knowledge`), `KB_DIR` wrong, or articles are `draft`/`deprecated`; run `pnpm kb:lint` |
