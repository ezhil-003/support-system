<!-- intent-skills:start -->

## Skill Loading

Use the repository’s installed Intent. If it is unavailable, report the missing dependency instead of downloading a replacement.
Before editing files for a substantial task:

- Run `pnpm exec intent list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `pnpm exec intent load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.

<!-- intent-skills:end -->

# Project guide — `apps/support-panel`

React 19 + Vite 8 SPA (TanStack Router file-based routes, TanStack Query, Tailwind v4, React Compiler) for the AI-powered support portal. Read the root [`AGENTS.md`](../../AGENTS.md) first; this section is the frontend quick reference.

## Read before coding

| Topic                                                 | Doc                                                                                                                                |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Structure, routing, API client, auth state, forms     | [`docs/06-frontend-guide.md`](../../docs/06-frontend-guide.md)                                                                     |
| Visual system, every page/wireframe, components, a11y | [`docs/07-ui-design.md`](../../docs/07-ui-design.md)                                                                               |
| API contract (what the backend returns)               | [`docs/03-api-reference.md`](../../docs/03-api-reference.md)                                                                       |
| Login/logout/JWT handling                             | [`docs/04-auth-and-security.md`](../../docs/04-auth-and-security.md) §7                                                            |
| Error UX mapping                                      | [`docs/10-error-handling.md`](../../docs/10-error-handling.md) §6                                                                  |
| AI UI behaviour (draft reply, chatbot)                | [`docs/06-frontend-guide.md`](../../docs/06-frontend-guide.md) §10, [`docs/08-ai-integration.md`](../../docs/08-ai-integration.md) |
| Who can see/do what                                   | [`docs/09-business-logic.md`](../../docs/09-business-logic.md)                                                                     |

## Do

- Keep routes thin; put feature code in `src/features/<domain>/`, generic UI in `src/components/ui/`, helpers in `src/lib/`.
- All HTTP goes through `src/lib/api/client.ts` (Bearer header, envelope parsing, `ApiError`, global 401 handling). No `fetch` in components.
- Filters, sort and page live in the URL (`validateSearch`), never in `useState`. Loaders start requests; components read them with `useSuspenseQuery` inside `<AsyncBoundary>` (docs/06 §3, §6).
- Creates use `useRetrySafeWrite`, so trying again can't create a duplicate.
- Server state in TanStack Query with key factories per feature; AI actions are mutations. Invalidate precisely after mutations.
- Validate forms with the Zod schemas from `@support-system/contracts`; map server `details[].path` to fields.
- Every data view has loading, empty, error (with retry) and success states.
- Role guards in `beforeLoad` are UX only — never rely on hiding UI for security.
- Render user/AI text as plain text. Label AI output "AI suggestion — review before use". AI replies are only ever _inserted into an editable box_; sending is a separate explicit click.
- Use design tokens and the badge/colour maps (`lib/constants.ts`); never convey state by colour alone; keep it keyboard-accessible and responsive at 360/768/1280.
- Use the `@/` alias (`#/` also works). `VITE_API_URL` is the API origin without `/api`.

## Don't

- Don't edit `src/routeTree.gen.ts` (generated). Don't remove plugins from `vite.config.ts` (React Compiler, `redact()`, router plugin).
- Don't use `dangerouslySetInnerHTML`, `window.confirm/alert`, `console.*`, `any`, emojis as icons, or `localStorage` outside `features/auth/storage.ts`.
- Don't import `@support-system/db`, `logger`, or `result` (Node-only). Only `@support-system/contracts` is allowed.
- Don't put secrets in `VITE_*` variables.
- Don't hand-maintain `useMemo`/`useCallback` — the React Compiler handles memoisation; keep components pure.
- Don't leave the scaffold text ("Welcome to TanStack Start") anywhere.

## Commands

```bash
pnpm --filter support-panel dev                # vite on :3000
pnpm --filter support-panel build              # type check + vite build → dist/
pnpm --filter support-panel generate-routes    # regenerate routeTree.gen.ts
pnpm vitest run --project support-panel        # node env (no DOM): test pure logic
```
