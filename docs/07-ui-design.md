# 07 — UI design

The PDF only asks for "a responsive and user-friendly interface". This document defines the visual system and every screen so the result looks coherent and professional. If a design skill suggests something that conflicts with this file, **this file wins**.

## 1. Direction

A **paper-and-ink** support desk (see D-21): a warm paper background with white sheets laid on it, 2px ink frames, hard offset shadows, one mustard accent and monospace type. It comes from the owner's dashboard reference. Dense-but-readable tables for agents, friendly spacious forms for customers. No gradients-for-decoration, no glassmorphism, no soft blurred shadows, no emoji as icons. Light theme only for now (dark theme = stretch).

## 2. Tokens (implemented in `src/styles.css`, Tailwind v4 `@theme static`)

The stylesheet is the source of truth for values; this table explains the intent. Tailwind's default palette and radius/shadow scales are **removed**, so `bg-slate-*`, `bg-indigo-*`, `rounded-lg` and `shadow-md` do nothing. Use the tokens below.

| Token (utility)                                                | Value                                                          | Use                                                                                                                                 |
| -------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `--font-sans` (also `font-mono`)                               | Space Mono, self-hosted via `@fontsource/space-mono` (400/700) | all UI text, ticket ids, numbers                                                                                                    |
| `--font-prose` (`font-prose`)                                  | system sans stack                                              | long reading only: ticket bodies, conversation, chatbot answers                                                                     |
| `paper`, `paper-deep`                                          | `#e3ddd8`, `#d2cbc4`                                           | page background (the desk); hover on paper                                                                                          |
| `sheet`, `sheet-muted`                                         | `#ffffff`, `#f6f4f1`                                           | cards, tables, dialogs; quiet panels, disabled fills                                                                                |
| `ink`                                                          | `#131009`                                                      | text, 2px frames, hard shadows (no pure black)                                                                                      |
| `ink-soft`, `ink-faint`                                        | `#4a463f`, `#6b665d`                                           | secondary text; placeholders and meta (both ≥ 4.5:1 on sheet)                                                                       |
| `line`, `line-strong`                                          | `#e5e2de`, `#8a847a`                                           | hairline dividers; input borders (≥ 3:1)                                                                                            |
| `accent` (`-hover`, `-soft`, `-ink`)                           | `#dec870` (`#d4b94f`, `#f1e9c5`, `#6b5a0c`)                    | the one accent: primary button fill, highlight card, progress fill. **Never** mustard text on white; use `accent-ink` for gold text |
| `success`, `danger`                                            | `#2c7a47`, `#b8323d`                                           | trend and error text (≥ 4.5:1); `success-bar` for completed progress                                                                |
| `sky`, `lilac`, `mint`, `rose` (+ `-line`, `-ink`), `avatar-*` | pastels                                                        | data colours. Only for status badges, avatars and charts                                                                            |
| radius                                                         | none, except `rounded-full`                                    | boxes are square; round only for avatars, dots and icon buttons                                                                     |
| shadow                                                         | `shadow-hard-sm` 2px, `shadow-hard` 4px, `shadow-hard-lg` 8px  | a hard ink offset means "raised or interactive": buttons and selects, highlight card, dialogs and chat panel                        |
| spacing                                                        | Tailwind 4-px scale                                            | page padding `p-4 sm:p-6 lg:p-8`; section gap `space-y-6`                                                                           |
| type scale                                                     | Tailwind defaults                                              | page title `text-2xl font-bold`; section `text-lg font-bold`; body `text-sm`/`text-base`; meta `text-xs text-ink-soft`              |
| helpers                                                        | `press`, `hatch-sky`, `link`                                   | lift on hover and sink on click; chart bar fill; inline link                                                                        |

### Class recipes

| Element             | Classes                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------- |
| Card                | `border-2 border-ink bg-sheet` (highlight variant: `bg-accent-soft shadow-hard`)                |
| Primary button      | `border-2 border-ink bg-accent px-5 py-2 font-bold shadow-hard-sm press`                        |
| Secondary button    | same, `bg-sheet`                                                                                |
| Danger button       | same, `bg-danger text-white`                                                                    |
| Input               | `h-10 border border-line-strong bg-sheet px-3`; error: `border-2 border-danger` plus text below |
| Table header        | `border-b-2 border-ink`; rows `border-b border-line`                                            |
| Dialog / chat panel | `border-2 border-ink bg-sheet shadow-hard-lg`                                                   |
| Focus               | global `:focus-visible` 2px ink outline, offset 2px. Never remove it                            |

### Status & priority badges (always **text + colour**, never colour alone)

Badge shape: `inline-block border px-2 py-0.5 text-xs font-bold`, using the matching `bg-*`, `text-*-ink`, `border-*-line` tokens. Status is a **hue**, priority is an **intensity**, so the two never look alike side by side.

| Value                | Label       | Tokens                                                         |
| -------------------- | ----------- | -------------------------------------------------------------- |
| status `new`         | New         | `status-new` (sky)                                             |
| status `open`        | Open        | `status-open` (lilac)                                          |
| status `in_progress` | In Progress | `status-in-progress` (accent-soft / accent-ink)                |
| status `resolved`    | Resolved    | `status-resolved` (mint)                                       |
| priority `low`       | Low         | `priority-low` (quiet grey)                                    |
| priority `medium`    | Medium      | `priority-medium` (white, ink outline)                         |
| priority `high`      | High        | `priority-high` (solid ink, white text)                        |
| priority `urgent`    | Urgent      | `priority-urgent` (rose / danger-ink, plus a small filled dot) |

Category chips: neutral chip (`border border-line bg-sheet-muted`) with label (Technical / Billing / Account / General).

## 3. Layout

- **Auth pages**: centred card (`max-w-md`) on `bg`, product name above, link to the other page below. Optional left illustration panel on `lg+` (not required).
- **Customer shell**: top bar (logo/name left, "My tickets", "New ticket" links, user menu with name + role + **Log out** right). Content `max-w-5xl mx-auto`.
- **Agent shell**: fixed left **sidebar** on `lg+` (Dashboard, My tickets shortcut `assignedTo=me`, Unassigned shortcut), top bar with user menu; below `lg` the sidebar becomes a slide-over opened by a hamburger. Content `max-w-7xl`.
- Page header component: title, optional subtitle, right-aligned primary action.

## 4. Responsive rules

| Breakpoint      | Behaviour                                                                                                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `< sm` (mobile) | Single column; tables become **card lists** (each ticket a card: subject, badges, meta); filters collapse into a "Filters" disclosure; chat opens full-screen; tap targets ≥ 44 px |
| `sm–md`         | Two-column form rows where sensible; stat cards 2×3 grid                                                                                                                           |
| `lg+`           | Sidebar visible (agent), ticket detail two-column (conversation 2/3, side panel 1/3), table view                                                                                   |

Test at 360, 768, 1280 widths. No horizontal page scroll at any width (tables scroll inside their container if ever needed).

## 5. Screens

### 5.0 Landing `/` (signed-out visitors)

Explains what the portal does and how it is built, with the product itself as evidence: a hero with a real-looking ticket, the demo accounts (`#demo`), the journey of one ticket (what happens / what makes it safe), the design decisions (usual way / our way / why), and what the AI may not do. All copy is in `features/landing/content.ts`; a row may only claim what the code does. No statistics, logos or testimonials. A signed-in visitor goes straight to their role home.

For interviewers it also shows: measured results of the three knowledge pipelines (`#results`) with the cost of 1,000 questions at dated list prices, why the articles are OKF and where tokens are saved (`#knowledge`), the model choice (`#model`) and the tech stack (`#stack`). Every figure lives in `features/landing/content.ts` and comes from `pnpm kb:eval full index rag`; rerun it and update the figures and their date together. Cost is computed from the token counts, never typed in.

### 5.1 Login `/login`

```
┌───────────────────────────────┐
│       PulseHook Support       │
│  Sign in to your account      │
│  Email    [______________]    │
│  Password [______________] [show] │   (icon button, not an emoji)
│  [        Sign in        ]    │
│  New here? Create an account  │
└───────────────────────────────┘
```

Errors: form-level `Alert` for `401` ("Invalid email or password"); field errors for format. Success flash from registration shown as a green `Alert`/toast above the form.

### 5.2 Register `/register`

Fields: Full Name · Email · Password (+ hint) · Confirm Password · **Register** button · link "Already have an account? Sign in". Live match indicator on confirm field (text, not just colour). `409` → error under Email: "An account with this email already exists".

### 5.3 Customer dashboard `/customer` — "My tickets"

```
My tickets                                   [ + New ticket ]
[ status ▾ ]  [ search… ]
┌─────────────────────────────────────────────────────────────┐
│ #a1b2  Cannot log in            [Open] [High]  Account   2h │
│ #c3d4  Charged twice            [New]  [Urgent] Billing  1d │
└─────────────────────────────────────────────────────────────┘
pagination
```

Each row/card → ticket detail. Empty state: illustration-free message "You haven't raised any tickets yet" + button. Short ticket reference: first 8 chars of the UUID, monospace (`#a1b2c3d4`).

### 5.4 New ticket `/customer/tickets/new`

Card form: Subject · Description (counter 0/5000) · Category · Priority · Attachment (drag-drop or file button; shows file name/size, remove ×; helper "PNG, JPG, WebP, PDF or TXT, up to 5 MB") · [Suggest category & priority] (secondary) · [Submit ticket] (primary) · Cancel. After success → toast "Ticket created" → ticket detail.
AI suggestion UX: result appears as a small inline callout "AI suggests **Billing · High**" with **Apply** / **Dismiss**.

### 5.5 Customer ticket detail `/customer/tickets/$ticketId`

```
← Back to tickets
Cannot log in                       [Open] [High] [Account]
Opened 2 h ago · Assigned to Alex Agent
┌ Conversation ───────────────────────────────┐
│ You · 2 h ago         (original description)│
│ Alex Agent (Support) · 1 h ago   reply      │
│ You · 20 min ago      follow-up             │
└─────────────────────────────────────────────┘
[ Write a follow-up…                    ] [Send]
Attachments: receipt.pdf (120 KB) ⬇
```

Own messages right-aligned with an `accent-soft` tint, agent messages left-aligned/white with an "Agent" tag. If `resolved`: info banner "This ticket is resolved. Sending a message will reopen it." Edit/Delete actions appear only while status is `new` (edit opens a dialog; delete asks for confirmation in a dialog — **do not use `window.confirm`**).

### 5.6 Agent dashboard `/agent`

```
Dashboard
[Total 42] [New 8] [Open 14] [In progress 12] [Resolved 8]       ← StatCards (clicking one applies the status filter)
Filters: [Search…] [Status ▾] [Priority ▾] [Category ▾] [Assigned ▾]  [Clear]
┌ Ticket │ Customer │ Category │ Priority │ Status │ Assignee │ Updated ┐
│ …                                                                     │
└────────────────────────────────────────────────────────────────────────┘
Rows per page ▾   « 1 2 3 »
```

- Search is debounced (300 ms) and stored in the URL. Sortable columns: Priority, Updated, Created.
- Row click → detail. Inline quick actions in row: assignee select and status select are **not** required in the table (keep it simple); they live on the detail page. (Optional stretch: inline.)
- Empty: "No tickets match your filters" + Clear filters.
- Charts (ST-4): a small donut (status) and bar (category) above the table, using accessible colours and text totals; only after mandatory work.

### 5.7 Agent ticket detail `/agent/tickets/$ticketId`

Two columns on `lg+`:

Left (conversation):

- Header: subject, badges, created/updated.
- Description + conversation. **Internal notes** are visually distinct (amber background, lock label "Internal note — not visible to the customer").
- Composer with tabs: **Reply** | **Internal note**.
  - Reply tab: textarea, [Draft reply with AI] (secondary, sparkle icon), [Send reply]. AI draft banner when inserted ([`06-frontend-guide.md`](./06-frontend-guide.md) §10).
  - Note tab: textarea, [Add note].

Right (side panel, stacked cards):

1. **Details**: Status select · Priority select · Category select · Assigned-to select (agents list + "Unassigned") — each change calls `PUT` and toasts; selects disabled while saving.
2. **Customer**: name, email, member since, count of their other tickets (optional).
3. **AI analysis** (labelled "AI suggestion — review before use"): summary, suggested category/priority with **Apply**, suggested resolution (copy button), model name, [Re-run analysis].
4. **Attachments** list with download.

Mobile: right column stacks **above** the conversation as collapsible sections (Details expanded, others collapsed).

### 5.7a Agent insights `/agent/insights`

Nav item "Insights". Ticket figures (waiting for a first answer, average first response and resolution), tickets per day, by status, category and priority; AI tokens per day, per feature (with calls answered free) and the unanswered questions. One series per chart, values labelled, table view for each.

On the agent ticket page: a **Summary** card, a **Similar resolved tickets** card, and a suggested assignee with an Assign button. On the new-ticket form: help articles that may answer the question, shown before the customer submits.

### 5.8 Chatbot widget (customer pages)

Floating round button (bottom-right, `z-50`, `aria-label="Open help chat"`). Panel `w-96 h-[32rem]` on `sm+`, full-screen sheet on mobile. Header "Help assistant" + close. Messages list (`role="log"`, `aria-live="polite"`), assistant bubbles show "Sources: …" chips. Input at bottom with send button; Enter sends, Shift+Enter newline. Suggested prompt chips on first open: "Why are my webhook deliveries failing?", "What do the Pro and Business plans include?", "How can I request a refund?", "How can I reset my password?", "What is the status of my latest ticket?". Answers about the customer's own tickets show those tickets as links with their status. If `answered=false`: fallback text + "Create a ticket" button. Footer note: "AI answers are based on our help articles."

### 5.9 Global states

- **403/404 on a ticket**: "We couldn't find that ticket" screen with link back (do not distinguish between nonexistent and not-yours).
- **App error boundary**: "Something went wrong" + Reload.
- **Offline/network error**: inline Alert with Retry.
- **Session expired**: redirect to `/login?redirect=…` with Alert "Your session expired. Please sign in again."

## 6. Component specs (`components/ui`)

Build these first; everything else composes them. All support `className` merge, forwarded `ref` (React 19: ref as prop), `disabled`, and the global visible focus outline (2px ink, see the recipes above).

| Component                     | Notes                                                                                                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                      | variants `primary                                                                                                                                        | secondary | ghost | danger`; sizes `sm | md`; `loading`prop shows spinner +`aria-busy`, disables clicks |
| `Input`, `Textarea`, `Select` | consistent height (`h-10`), border `border-line-strong`, error state red border + icon; paired with `FormField` (label, hint, error, `aria-describedby`) |
| `Badge`                       | takes tone; `StatusBadge`/`PriorityBadge` wrap it with the maps above                                                                                    |
| `Card`                        | `border-2 border-ink bg-sheet`, optional header/footer                                                                                                   |
| `Dialog`                      | built on native `<dialog>` or a focus-trapped div; Esc closes; returns focus; used for confirm/edit                                                      |
| `Toast`                       | top-right stack, auto-dismiss 5 s (errors 8 s), `role="status"` / `role="alert"` for errors, dismiss button                                              |
| `Alert`                       | inline info/success/warn/error                                                                                                                           |
| `Skeleton`, `Spinner`         | loading states                                                                                                                                           |
| `EmptyState`, `ErrorState`    | message + optional action/retry                                                                                                                          |
| `Table`                       | semantic `<table>` with `<th scope>`; responsive wrapper; sortable header buttons with `aria-sort`                                                       |
| `Pagination`                  | prev/next + page numbers as links (the next page loads on hover, opens in a new tab), shows "Showing 11–20 of 42", keyboard accessible                   |
| `FileInput`                   | accessible label, shows selected file, validates type/size                                                                                               |

Icons: use one inline-SVG icon set consistently (e.g. add `lucide-react`, or hand-written SVGs) — never emojis in the shipped UI.

## 7. Content & microcopy

- Sentence case everywhere. Buttons are verbs: "Create ticket", "Send reply", "Add note", "Draft reply with AI".
- Success: "Ticket created", "Reply sent", "Status updated". Errors say what happened and what to do: "We couldn't send your reply. Check your connection and try again."
- AI always labelled as AI. Never imply AI answers are final: "AI suggestion — review before use".
- Don't expose technical error codes to end users (log them in the console only through the logger in dev tools, not `console.*` in committed code).

## 8. Accessibility (WCAG 2.1 AA target)

- Semantic landmarks (`header`, `nav`, `main`), one `h1` per page, logical heading order.
- All inputs labelled; errors announced (`role="alert"` or `aria-live`); focus moves to the first error on failed submit; dialog focus trap/return.
- Contrast ≥ 4.5:1 body text, 3:1 large text/UI borders. Don't convey state by colour only (badges have text).
- Fully keyboard operable (tab order, Enter/Space on custom controls, Esc to close). Visible focus ring everywhere.
- `prefers-reduced-motion`: disable non-essential transitions. Motion is minimal anyway (150 ms fades, spinner).
- Chat: `role="log"`, labelled input, focus on open.

## 9. Polish checklist (before screenshots)

- [x] No leftover "Welcome to TanStack Start" text; document `<title>` set per page (`VITE_APP_TITLE` as the base).
- [x] Seeded data makes every screen look populated; empty states also checked.
- [x] Consistent spacing/typography; no unstyled native controls.
- [x] 360 / 768 / 1280 px checked; no overflow.
- [x] Loading skeletons shown on slow network (throttle in devtools).
- [x] Screenshots captured into `docs/screenshots/` (login, register, customer list, new ticket, customer detail, agent dashboard, agent detail with AI panel, chatbot).
