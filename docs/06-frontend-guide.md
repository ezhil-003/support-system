# 06 — Frontend guide (`apps/support-panel`)

Vite 8 SPA · React 19 (+ React Compiler) · TanStack Router (file-based) · TanStack Query · TanStack Form · TanStack Table · TanStack Store · ky · Tailwind CSS 4 · Zod · t3-env. Dev server on `:3000`. Visual rules are in [`07-ui-design.md`](./07-ui-design.md); the API it talks to is [`03-api-reference.md`](./03-api-reference.md).

## 1. What exists today

Everything in §2 is implemented. Three things that are easy to miss:

- `routes/__root.tsx` sets the document title and description from each route's `head`. The static tags for link previews are in `index.html`, filled in by the `documentHead` plugin in `vite.config.ts` (`VITE_SITE_URL`), because preview bots don't run JavaScript.
- The agent ticket table (`features/agent/TicketTable.tsx`) uses TanStack Table with `manualSorting`: sort state lives in the URL, the server sorts, and headers expose `aria-sort`.
- `pnpm build` type-checks first (`tsc --noEmit`); Vite alone would not.

Aliases: `#/…` and `@/…` → `src/…`. Prefer `@/`. `VITE_API_URL` is the API **origin** (no `/api` suffix); the client appends `/api`.

Use the React Compiler's assumptions: no manual `useMemo`/`useCallback` unless profiling says so; keep components pure; don't mutate props/state.

## 2. Target structure

```
src/
├── main.tsx  router.tsx  env.ts  styles.css
├── routes/                              # TanStack file-based routes (thin: load data, compose features)
│   ├── __root.tsx                       # <Toaster/>, document title + description, errorComponent, notFoundComponent
│   ├── index.tsx                        # landing page; a signed-in visitor is redirected to their role home
│   ├── login.tsx   register.tsx         # public; if already authenticated → redirect to role home
│   ├── _authed.tsx                      # pathless layout: guard (token + profile) → else /login?redirect=
│   ├── _authed/customer.tsx             # layout: customer shell + chatbot widget; guard role === customer
│   ├── _authed/customer/index.tsx       # /customer          → My tickets (dashboard)
│   ├── _authed/customer/tickets.new.tsx # /customer/tickets/new
│   ├── _authed/customer/tickets.$ticketId.tsx
│   ├── _authed/agent.tsx                # layout: agent shell (sidebar); guard role === agent
│   ├── _authed/agent/index.tsx          # /agent             → stats + ticket table
│   └── _authed/agent/tickets.$ticketId.tsx
├── features/
│   ├── landing/     LandingPage.tsx  content.ts (every claim on the page, in one file)
│   ├── auth/        api.ts  queries.ts  hooks.ts (useUser, useLogin/useRegister/useLogout)  storage.ts (session store)  forms
│   ├── tickets/     api.ts  queries.ts  search.ts (URL search params)  components/
│   ├── agent/       StatCards TicketFilters TicketTable DetailsPanel CustomerCard AiAnalysisPanel ReplyComposer
│   └── ai/          api.ts  queries.ts  ChatWidget.tsx (launcher)  ChatPanel.tsx (loaded on first open)
├── components/
│   ├── ui/          Button Input Select Badge Card Dialog Skeleton States Pagination SearchBox AsyncBoundary Toast …
│   ├── form/        TanStack Form wiring
│   └── layout/      AppShell PageHeader RouteError ShellSkeleton
└── lib/
    ├── api/client.ts   # ky wrapper (see §4)
    ├── retry-safe-write.ts  # Idempotency-Key handling (see §6)
    ├── title.ts        # APP_NAME, APP_DESCRIPTION, pageHead()
    └── forms.ts  format.ts  constants.ts  redirect.ts  cn.ts
```

Rules of thumb: routes stay thin; business UI goes in `features/<domain>`; generic building blocks in `components/ui`. A feature never imports another feature's _components_ — share through `components/` or `lib/`.

Add `@support-system/contracts` as a workspace dependency of the panel. Use its Zod schemas for form validation and its inferred types for API data. Do not duplicate enum lists in the panel.

## 3. Routing & guards

- Pathless layout `_authed.tsx` and role layouts implement guards in `beforeLoad` using router context `{ queryClient, auth }`. Throw `redirect({ to: '/login', search: { redirect: location.href } })` when unauthenticated; `redirect({ to: roleHome })` on wrong role.
- Auth context must be available **before** guards run: build it in `getRouter()` from storage + the profile query (`queryClient.ensureQueryData(profileQuery)`), and `router.invalidate()` after login/logout.
- **Search params are state.** List routes declare them with Zod in `features/tickets/search.ts` and `validateSearch`: every key has a default and a `.catch`, so a hand-edited URL gives a working page. `stripSearchParams` keeps defaults out of the URL. Components call `Route.useSearch()`; nothing copies filters into `useState`.
- **Loaders start the requests; components read the cache.** `loaderDeps` names the search values the data depends on.
  - List pages `void prefetchQuery(...)` for everything at once and don't wait: the page frame renders immediately and each part fills in behind its own skeleton.
  - Detail pages `await` the ticket, because its title is the document title and a missing one is a different page (`notFound()` → `notFoundComponent`). Other data on them is started, not awaited.
  - `beforeLoad` rejects an id that isn't a UUID without asking the API.
- `defaultPreload: 'intent'`: pointing at a link loads its code and data, pagination included (it is made of links). `defaultPreloadStaleTime: 0` leaves freshness to Query.
- `defaultPendingMs: 200`, `defaultPendingMinMs: 300`: a fast page shows no skeleton, a slow one never flashes it. `_authed` has the shell skeleton, detail routes the ticket skeleton, `RouteError` is the default error screen with Retry.
- `main.tsx` loads the matched route's code at the same time as the session check, not after it.

## 4. API client (`lib/api/client.ts`)

One function everything uses:

```ts
api<T>(path: string, init?: { method?, body?, query?, signal?, formData? }): Promise<ApiResult<T>>
```

- Built on **ky 2** (`ky.create({ prefix, timeout: 30_000, retry: 0, hooks })`). Base: `${env.VITE_API_URL}/api`. A `beforeRequest` hook adds `Authorization: Bearer <token>` when a token exists. JSON bodies get `content-type: application/json`; `FormData` is sent untouched (browser sets the boundary). Retries are left to TanStack Query, never ky.
- Parses the envelope. `success: true` → returns `data` (+ `meta`). `success: false` or non-2xx (ky's `HTTPError`, body in `error.data`) → throws `ApiError { status, code, message, details? }`. Network failure/timeout → `ApiError { status: 0, code: 'NETWORK_ERROR' }`. Non-JSON error body (proxy 502 etc.) → `code: 'UNKNOWN'` with a generic message.
- 401 (except for `/auth/login` and `/auth/register`): clear token + query cache, redirect to `/login?redirect=…` — implemented once, here.
- Honors `AbortSignal` (TanStack Query passes one).
- File download helper `downloadFile(path, filename)` → `http.get().blob()` (same Bearer hook) → temporary object URL → click → revoke. Components use it through the `useDownloadAttachment` mutation.

Feature modules (`features/tickets/api.ts`) are plain typed functions around `api()`; **no component calls `fetch` or `ky` directly**.

## 5. Auth state

- `features/auth/storage.ts` holds a **TanStack Store** (`sessionStore`, state `{ token, source }`) mirrored to `localStorage['support.token']`. It is the only file that touches `localStorage`. Exports `getToken/setToken/clearToken` plus the store. A `storage` event listener syncs the store when another tab changes the token (`source: 'external'`).
- `router.tsx` subscribes to the store: when the token disappears from another tab, `endSession()` runs (clear cache, go to `/login?redirect=…&reason=expired`). The same `endSession()` is the 401 handler of the API client.
- `features/auth/hooks.ts`: `useUser()` (profile query) and three **mutations**:
  - `useLogin(redirect?)` → `POST /auth/login` → `setToken` → `queryClient.setQueryData(['auth','profile'], { user })` → `router.invalidate()` → navigate to `redirect` (validated by `safeRedirect`) or the role home.
  - `useRegister()` → `POST /auth/register` → success toast "Account created. Please sign in." → `/login`.
  - `useLogout()` → `POST /auth/logout`; `onSettled` always clears the token and cache and navigates to `/login`, so a failed request never traps the user.
- On app start: if a token exists, `GET /auth/profile`; success → hydrate; 401 → clear token. While loading show a full-page spinner (no flash of the login page).
- Redirect param safety: only accept values starting with a single `/` (reject `//evil.com`, absolute URLs).
- Other client state that React must subscribe to (currently only toasts, `components/ui/toast-store.ts`) also uses a TanStack Store with `useSelector`. Server data never goes in a store; that is TanStack Query's job.

## 6. Server-state conventions (TanStack Query)

Query keys (put them in each feature's `queries.ts`, never inline strings):

```ts
['auth', 'profile'][('tickets', 'list', params)][('tickets', 'detail', id)][
  ('tickets', 'stats')
][('agents', 'list')];
```

- Default options in `getContext()`: `staleTime: 30_000`, `retry` = 1 for GET and **never** for 4xx, mutations don't retry.
- **Lists use `useSuspenseQuery` inside `<AsyncBoundary>`** (Suspense + an error boundary with Retry + a skeleton of the same shape). `useDeferredValue(search)` keeps the old rows on screen, dimmed, while the next page loads, so the skeleton appears only the first time.
- **A response is used, not fetched again.** Creating or editing a ticket and sending a message put the returned object in the cache and invalidate only lists and stats.
- **Agent changes are optimistic and versioned.** The select moves at once; the request carries `expectedVersion`; a `409` rolls back, loads the latest ticket and says why. A mutation `scope` sends changes to one ticket in order.
- **Creates are retry-safe.** `useRetrySafeWrite` gives each write an `Idempotency-Key` and keeps it while the outcome is unknown (network error, timeout, 5xx). It takes a new one after success, a 4xx, or a change in the content. A file already uploaded is reused by the retry.
- AI calls are **mutations** (explicit user action, not cached queries).
- No polling: an analysis that arrives while the page is open shows on the next focus or refresh.

## 7. Forms & validation

- Use the shared Zod schema from `@support-system/contracts` for client validation **and** show server `details` from `ApiError` on the matching field (`details[].path` → field name). Server errors without a path → form-level `<Alert>`.
- All forms use **`@tanstack/react-form`** through `useAppForm` (`components/form/`): `TextField`, `PasswordField`, `TextareaField`, `SelectField`, `FileField` and `SubmitButton` read the field/form context, so a form only declares fields. Validation: `validationLogic: formValidation` with `validators: { onDynamic: <schema> }`. The contract schema is passed directly when its input type equals the form values; otherwise (optional or defaulted keys) wrap it in `schemaValidator(schema)` from `lib/forms.ts`. Before sending, parse the values with the contract schema again.
- `applyServerError(form, error, fallback)` puts `details[].path` messages on the matching fields (`CONFLICT` goes to `email`) and returns a message for a form-level `<Alert>` when nothing matched.
- Validate on submit, then on every change (`formValidation`). Not on blur: a form-level schema validator would flag untouched fields and block submit (see the comment in `components/form/index.ts`). Disable the submit button while pending and show a spinner (`SubmitButton`); prevent double submit.
- Always associate `<label htmlFor>`; error text with `aria-describedby`; set `aria-invalid`; focus the first invalid field on failed submit.
- Password inputs: `type="password"`, `autocomplete="new-password"` on register and `current-password` on login, optional show/hide toggle. Never store passwords in state longer than needed or in URL/localStorage.
- Registration: fields Full Name, Email, Password, Confirm Password; inline requirement hint under Password ("8+ characters, a letter and a number"); on `201` → redirect `/login` with success toast "Account created. Please sign in."
- Ticket form: Subject, Description (live char counter), Category select, Priority select, optional file input (client-side type/size pre-check mirroring server), optional "Suggest category & priority" button → `classify-ticket` draft mode, filling the selects **only on the user's explicit "Apply"** (never silently overwrite their choice).
- Multipart: build `FormData` (append `attachment` only if present) and pass to `api()`.

## 8. Rendering rules

- All user/AI text rendered as text nodes with `white-space: pre-wrap` (preserve line breaks). **Never** `dangerouslySetInnerHTML`; if you ever add markdown rendering, use a sanitising renderer and disable raw HTML.
- Dates: `Intl.DateTimeFormat` (absolute) + relative (“2 h ago”) with `title` tooltip of the absolute time. Server times are UTC ISO strings.
- Enum → label/colour mapping lives in `lib/constants.ts` only.
- Never display `password`, token, or internal fields; customers never see `isInternal`, `aiAssisted`, `aiAnalysis`, other users' emails.
- Customer view hides "Internal note" UI entirely; the data isn't present anyway (server-filtered).

## 9. Error & loading UX (summary — full rules in [`10-error-handling.md`](./10-error-handling.md) §6)

- Every query-driven view implements: **loading** (skeleton), **empty** (message + action), **error** (message + Retry), **success**.
- Mutations: success toast; failure toast (or inline field errors for validation). 403/404 on detail routes → dedicated "not found / no access" screen.
- Root `errorComponent` catches render errors (friendly screen + reload button, no stack).

## 10. AI UI behaviour

- **Agent ticket page → AI panel** (right column / collapsible on mobile): shows analysis (category, priority, summary, suggested resolution) labelled "AI suggestion — review before use"; buttons: _Apply category & priority_ (calls `PUT`), _Re-run analysis_ (`classify-ticket` with `ticketId`). If no analysis: "AI analysis not available yet" + _Run analysis_.
- **Reply composer**: _Draft reply with AI_ → loading state → draft inserted into the editable textarea with a visible "AI draft — edit before sending" banner; _Send reply_ is a separate explicit click; sets `aiAssisted: true` if the draft was inserted (even if edited). If the draft replaces text the agent had typed, _Bring back my text_ restores it. _Discard draft_ clears. Nothing is sent automatically, ever. Disable the button while generating; show friendly error text on `429/502`.
- **Chatbot widget** (customer layout): floating button bottom-right → panel (full-screen sheet on mobile). The panel's code loads on first open and stays mounted in `<Activity>`, so closing it keeps the conversation. Shows answer, "Sources" chips, links to the tickets it talks about, and when `answered=false` a "Create a ticket" button linking to `/customer/tickets/new`. Keeps `history` client-side (last ≤ 10 turns); typing indicator while pending; error bubble with retry. Disclaimer line: "Answers come from our help articles."

Progress: `apiStream` in `lib/api/client.ts` asks for `text/event-stream`, reports each `stage`, and resolves with the `result`; `useStagedMutation` turns the stage into words. The agent **Insights** page (`features/insights/`) draws its two chart forms with plain elements, each with a table view.

## 11. Testing the frontend

Vitest runs the panel project in a **node** environment (no DOM). So: unit-test pure logic (schemas, formatters, `api()` client with mocked `fetch`, redirect sanitiser, query-key factories). Component tests need `jsdom` + Testing Library — add them only if time permits (note in D-xx). Manually verify flows in the browser; capture screenshots for deliverable 7.

## 12. Gotchas

- `vite.config.ts` replaces the React runtime with `@tanstack/redact` in the production build (47 kB gzip smaller, D-38). `<Activity>`, `useEffectEvent` and `useDeferredValue` were checked in a browser on it; check any other newly used React API there too, not only in `pnpm dev`.
- After changing `packages/contracts` run `pnpm build:packages`, restart Vite if types don't refresh.
- Don't edit `routeTree.gen.ts`. If a route isn't picked up: save the file, or run `pnpm --filter support-panel generate-routes`.
- File-route naming: `tickets.$ticketId.tsx` → `/tickets/:ticketId` (dot = path separator, `$` = param, leading `_` = pathless layout, `index.tsx` = directory index).
- CORS: API allows only `CLIENT_URL` (default `http://localhost:3000`). Run the panel on port 3000 or change `CLIENT_URL`.
- `env.ts` validates `VITE_*` at import time; a bad `VITE_API_URL` throws on startup — that's intended.
- Oxlint warns on `console.*` and `any`.
