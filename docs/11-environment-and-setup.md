# 11 — Environment & setup

## 1. Prerequisites

- Node.js 24 (the workspace uses `@types/node@24`; any current LTS/Current that satisfies the dependencies works)
- pnpm 12 (`packageManager` is pinned to `pnpm@12.11.2`; use Corepack: `corepack enable`)
- PostgreSQL 15+ (local install **or** the Docker one-liner below)
- An AI API key (`MODEL_API_KEY`, e.g. from build.nvidia.com) — optional for everything except AI features

## 2. First-time setup

```bash
pnpm install

# 1) Database (Docker option)
docker run --name support-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=support_system \
  -p 5432:5432 -d postgres:17
#   (or use the docker-compose.yml described in §6)

# 2) Backend env
cp apps/support-api/.env.example apps/support-api/.env
#   edit: DATABASE_URL, JWT_SECRET, MODEL_API_KEY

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

| Variable                                        |                 Req?                 | Default                        | Notes                                                                                        |
| ----------------------------------------------- | :----------------------------------: | ------------------------------ | -------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                      |                                      | `development`                  | `development` \| `production` \| `test`                                                      |
| `PORT`                                          |                                      | `4000`                         |                                                                                              |
| `HOST`                                          |                                      | `localhost`                    | use `0.0.0.0` in containers                                                                  |
| `CLIENT_URL`                                    |                                      | `http://localhost:3000`        | the **only** allowed CORS origin                                                             |
| `LOG_LEVEL`                                     |                                      | `info`                         | `info` \| `warn` \| `error`                                                                  |
| `SERVICE_NAME` / `SERVICE_VERSION`              |                                      | `support-api` / `1.0.0`        | log resource attributes                                                                      |
| `COMMIT_SHA` / `REGION` / `INSTANCE_ID`         |                                      | —                              | optional log attributes                                                                      |
| `DB_URL`                                        | **✔** (make required outside `test`) | —                              | `postgresql://user:pass@host:5432/db`; the server needs pgvector                             |
| `JWT_SECRET`                                    |                **✔**                 | —                              | ≥ 32 chars; `openssl rand -base64 48`                                                        |
| `JWT_EXPIRES_IN`                                |                                      | `8h`                           | any `jsonwebtoken` duration                                                                  |
| `BCRYPT_ROUNDS`                                 |                                      | `12`                           | 10–14; tests may use 4                                                                       |
| `AI_ENABLED`                                    |                                      | `true`                         | `false` disables AI features cleanly                                                         |
| `AI_BASE_URL`                                   |                for AI                | —                              | any OpenAI-compatible base URL                                                               |
| `MODEL_API_KEY`                                 |                for AI                | —                              | key for that host; never log, never commit                                                   |
| `AI_MODEL`                                      |                for AI                | —                              | model id on that host                                                                        |
| `AI_EXTRA_BODY`                                 |                                      | —                              | JSON object merged into each request (e.g. turns reasoning off)                              |
| `AI_TIMEOUT_MS`                                 |                                      | `30000`                        | per AI call, retries included                                                                |
| `AI_RATE_LIMIT_MAX` / `AI_RATE_LIMIT_WINDOW_MS` |                                      | `20` / `300000`                | per-user limiter (free hosts also rate-limit upstream)                                       |
| `KB_DIR`                                        |                                      | `./knowledge`                  | OKF bundle root (relative to `apps/support-api`)                                             |
| `KB_STRATEGY`                                   |                                      | `auto`                         | `auto` \| `full` \| `index` \| `rag` — [`15-knowledge-okf.md`](./15-knowledge-okf.md) §5     |
| `KB_MIN_SIMILARITY` / `KB_MIN_COVERAGE`         |                                      | `0.22` / `0.3`                 | retrieval cut-off: a passage below both is dropped                                           |
| `AI_DAILY_TOKEN_BUDGET`                         |                                      | `200000`                       | tokens per user per UTC day; `0` = no limit                                                  |
| `AI_CACHE_ENABLED`                              |                                      | `true`                         | reuse verified chatbot answers                                                               |
| `EMBEDDING_ENABLED`                             |                                      | `true`                         | `false` = word search only                                                                   |
| `EMBEDDING_MODEL`                               |                                      | `nvidia/nemotron-3.5-embed-1b` | must return 1024 dimensions                                                                  |
| `EMBEDDING_BASE_URL` / `EMBEDDING_API_KEY`      |                                      | the AI values                  | set when embeddings come from another host, e.g. OpenRouter (`https://openrouter.ai/api/v1`) |
| `KB_CONTEXT_BUDGET_TOKENS`                      |                                      | `16000`                        | max estimated knowledge tokens per prompt                                                    |
| `KB_WATCH`                                      |                                      | `false`                        | dev-only bundle hot reload                                                                   |
| `BLOB_READ_WRITE_TOKEN`                         |             for uploads              | —                              | Vercel Blob read-write token (never log, never commit)                                       |
| `BLOB_ACCESS`                                   |                                      | `private`                      | `private` \| `public` — must match the Vercel Blob store access mode                         |
| `MAX_UPLOAD_BYTES`                              |                                      | `5242880`                      | 5 MB                                                                                         |

The checked-in `.env.example` currently lists only the scaffold variables; **extend it** with the rows above (placeholders only, never real secrets) when you add them to `environment.ts` — keep the two in sync.

### 3.2 Frontend — `apps/support-panel/.env`

| Variable         | Default                 | Notes                                                                      |
| ---------------- | ----------------------- | -------------------------------------------------------------------------- |
| `VITE_API_URL`   | `http://localhost:4000` | API origin; the client appends `/api`                                      |
| `VITE_APP_TITLE` | —                       | optional document title base                                               |
| `VITE_SITE_URL`  | —                       | public address of the panel, for `og:image`; found automatically on Vercel |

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

## 6. Docker

`docker-compose.yml` (repo root) has two uses; Podman works too.

```bash
docker compose up -d db                     # database only, for `pnpm dev`
docker compose --profile app up --build     # database, migrations, API (:4000), panel (:3000)
docker compose --profile app run --rm --no-deps migrate pnpm db:seed   # demo accounts, once it is up
```

- The database image is `pgvector/pgvector:pg17`. All ports listen on `127.0.0.1` only; change them with `DB_PORT`, `API_PORT`, `WEB_PORT`.
- `JWT_SECRET` (required) and the AI variables are read from the shell or the root `.env` and passed at run time. `.dockerignore` keeps `.env` out of every image.
- `Dockerfile` has three targets: `api` (production dependencies, non-root), `migrate` (one-shot tasks) and `web` (nginx with an SPA fallback). `VITE_API_URL` is baked into the panel at build time.
- The compose database password is for local use. A real deployment needs its own database, secrets and TLS.
- Attachments still need `BLOB_READ_WRITE_TOKEN`.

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
- Hosting suggestions (free tiers): API on Vercel Functions / Render / Railway / Fly, Postgres on Neon / Supabase / Railway, panel on Vercel / Netlify / Cloudflare Pages. Attachments use Vercel Blob (`BLOB_READ_WRITE_TOKEN`).

### 7.1 CI/CD with GitHub Actions + Vercel (two projects)

[`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml) builds both apps on GitHub Actions (`vercel pull` → `vercel build`) and uploads prebuilt artifacts to Vercel (`vercel deploy --prebuilt`). Native Vercel Git deployments are disabled in both `vercel.json` files (`"git": { "deploymentEnabled": false }`) so GitHub Actions is the single build/deploy pipeline.

- **Pull requests to `main`:** runs the quality gate (`lint`, `format:check`, `kb:lint`, `test`, `build`), deploys Preview builds for both `support-api` and `support-panel` (non-fork PRs), and posts/updates a PR comment with both preview URLs.
- **Pushes to `main` (and `workflow_dispatch` with `production`):** runs the quality gate, applies `pnpm db:migrate` and `pnpm kb:sync` when the `DB_URL` repository secret is configured, and deploys Production builds for both projects.

#### One-time Vercel project setup

Create two Vercel projects linked to this repository (or unlinked — GitHub Actions deploys directly via CLI):

| Vercel project  | Root Directory       | Framework Preset | Node.js Version |
| --------------- | -------------------- | ---------------- | --------------- |
| `support-api`   | `apps/support-api`   | Other (`null`)   | `24.x`          |
| `support-panel` | `apps/support-panel` | Vite             | `24.x`          |

Ensure **"Include source files outside of the Root Directory in the Build Step"** is enabled on both projects (Vercel default).

- `apps/support-api/api/index.mjs` re-exports the compiled serverless handler (`dist/vercel.js`), which lazily connects PostgreSQL and loads the OKF bundle once per cold start; `apps/support-api/vercel.json` bundles `knowledge/**` via `includeFiles`, sets `maxDuration: 60`, and rewrites `/(.*)` → `/api/index`.
- `apps/support-panel/vercel.json` outputs `dist`, adds immutable cache headers for `/assets/*` plus security headers, and rewrites `/(.*)` → `/index.html` for TanStack Router SPA navigation.

#### Required GitHub Actions secrets (`Settings → Secrets and variables → Actions`)

| Secret                    |    Required?    | Where to get it                                                                   |
| ------------------------- | :-------------: | --------------------------------------------------------------------------------- |
| `VERCEL_TOKEN`            |      **✔**      | Vercel Account Settings → Tokens                                                  |
| `VERCEL_ORG_ID`           |      **✔**      | Vercel Team/Account Settings (or `.vercel/project.json` after `vercel link`)      |
| `VERCEL_API_PROJECT_ID`   |      **✔**      | `support-api` Vercel Project Settings → General → Project ID                      |
| `VERCEL_PANEL_PROJECT_ID` |      **✔**      | `support-panel` Vercel Project Settings → General → Project ID                    |
| `DB_URL`                  | Optional (prod) | Production PostgreSQL URL; enables `pnpm db:migrate` + `pnpm kb:sync` before prod |

#### Vercel project environment variables

Configure runtime/build env vars directly in each Vercel project (Production and Preview):

- **`support-api`:** `DB_URL`, `JWT_SECRET`, `CLIENT_URL` (the `support-panel` origin), `BLOB_READ_WRITE_TOKEN`, `BLOB_ACCESS=private`, and AI vars (`AI_BASE_URL`, `AI_MODEL`, `MODEL_API_KEY`, optional `AI_EXTRA_BODY`, `EMBEDDING_*`).
- **`support-panel`:** `VITE_API_URL` (the `support-api` origin) and optional `VITE_APP_TITLE` (`PulseHook Support`). `VERCEL_PROJECT_PRODUCTION_URL` is supplied automatically by Vercel for `og:image`.

## 8. Troubleshooting

| Symptom                                                  | Cause / fix                                                                                                                  |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| API change in a `packages/*` module not visible          | forgot `pnpm build:packages`                                                                                                 |
| `DB_URL`-related boot failure                            | variable missing/invalid in the root `.env`                                                                                  |
| Migration fails on `CREATE EXTENSION vector`             | install pgvector, or have a superuser create the extension                                                                   |
| `drizzle-kit` "url is required"/connects to empty string | `DATABASE_URL` not exported in that shell                                                                                    |
| Browser "CORS error"                                     | panel isn't on `CLIENT_URL` origin/port (`http://localhost:3000`)                                                            |
| `429` while developing                                   | global limiter; raise `max` in dev or restart the process                                                                    |
| `pnpm install` refuses a very new package                | `minimumReleaseAge` policy — choose an older version, don't disable it                                                       |
| Native module build error                                | use pure-JS alternative (`bcryptjs`), native builds are blocked by `allowBuilds`                                             |
| Route not found after adding a panel route               | save the file / run `pnpm --filter support-panel generate-routes`                                                            |
| AI endpoints return 502 "not configured"                 | `MODEL_API_KEY`, `AI_BASE_URL` or `AI_MODEL` missing, or `AI_ENABLED=false`                                                  |
| AI calls fail with 429 quickly                           | The host's free-tier limit; wait, lower usage, or switch host; the API already retries with backoff                          |
| Chatbot always answers the fallback                      | bundle failed to load (check boot log `knowledge`), `KB_DIR` wrong, or articles are `draft`/`deprecated`; run `pnpm kb:lint` |
