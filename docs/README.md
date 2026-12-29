# Project documentation

Everything an engineer or coding agent needs to build the **AI-Powered Customer Support Portal**. Start with [`../AGENTS.md`](../AGENTS.md).

| #   | Document                                             | What it answers                                                                                                       |
| --- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 00  | [Requirements](./00-requirements.md)                 | What exactly must be built (traceable checklist from the assessment PDF), deliverables, deadline                      |
| 01  | [Architecture](./01-architecture.md)                 | System overview, components, data flow, request lifecycle, deployment shape                                           |
| 02  | [Database](./02-database.md)                         | Tables, enums, relations, indexes, migrations, seed data                                                              |
| 03  | [API reference](./03-api-reference.md)               | Every REST endpoint: auth, roles, request, response, errors                                                           |
| 04  | [Auth & security](./04-auth-and-security.md)         | Registration/login/logout flow, JWT, RBAC, security checklist                                                         |
| 05  | [Backend guide](./05-backend-guide.md)               | Folder structure, layering, patterns, how to add an endpoint                                                          |
| 06  | [Frontend guide](./06-frontend-guide.md)             | Folder structure, routing, data fetching, auth state, forms                                                           |
| 07  | [UI design](./07-ui-design.md)                       | Visual system, every page/wireframe, components, states, responsiveness, a11y                                         |
| 08  | [AI integration](./08-ai-integration.md)             | The 3 AI features, prompts, validation, failure handling, provider abstraction                                        |
| 09  | [Business logic](./09-business-logic.md)             | Ticket lifecycle, permission matrix, side effects, edge cases                                                         |
| 10  | [Error handling](./10-error-handling.md)             | Error classes, codes, response shape, frontend error UX, known gaps                                                   |
| 11  | [Environment & setup](./11-environment-and-setup.md) | Env vars, DB init, seed, running, Docker, deploy notes                                                                |
| 12  | [Testing & quality](./12-testing-and-quality.md)     | What to test, how, quality gates                                                                                      |
| 13  | [Implementation plan](./13-implementation-plan.md)   | Phased, ordered task list with file paths; deliverables checklist                                                     |
| 14  | [Decisions](./14-decisions.md)                       | Decisions made (with rationale) and open questions for the owner                                                      |
| 15  | [Knowledge base (OKF)](./15-knowledge-okf.md)        | OKF bundle first, RAG only if needed: options, escalation gate, loader, context strategies, authoring, `kb:*` scripts |

## Conventions used in these docs

- **MUST / MUST NOT** = hard requirement (assessment or security). **SHOULD** = default unless there is a reason. **MAY** = optional.
- `[M]` = mandatory in the assessment, `[S]` = stretch ("Additional Features" section).
- Paths are relative to the repo root. "(new)" = file/dir does not exist yet.
- Canonical enum values (used everywhere, lowercase in DB/API, labelled in UI):
  - roles: `customer`, `agent`
  - categories: `technical`, `billing`, `account`, `general`
  - priorities: `low`, `medium`, `high`, `urgent`
  - statuses: `new`, `open`, `in_progress`, `resolved`
