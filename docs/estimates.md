# MiniCloud estimates

Breakdown for one mid-level full-stack developer who knows TypeScript but
meets some of the tools (RabbitMQ, Nuxt, TypeORM migrations) for the first
time. Hours are focused work, including tests for that task. Ranges reflect
uncertainty; for a learning project plan by the upper bound.

| #   | Task                                                                                       |        Hours | Why this much                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------ | -----------: | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Monorepo setup: pnpm workspaces, tsconfig base, ESLint flat config, Prettier               |          3–4 | Mostly config, but the dual ESM/CJS build of shared packages (tsup) and Nest + Vite consuming the same package take trial and error. |
| 2   | `packages/contracts`: domain types, state machine, queue messages                          |          3–4 | Small code, big decisions: every app depends on these shapes. Includes the state machine test.                                       |
| 3   | `packages/api-client` with token refresh and tests                                         |          3–4 | The 401 → refresh → replay flow and error envelope need care and tests.                                                              |
| 4   | `packages/ui-tokens`                                                                       |            1 | A single CSS file.                                                                                                                   |
| 5   | api: project skeleton, config, global filter, validation, versioning, Swagger              |          4–5 | Many cross-cutting pieces; each is small but must work together (prefix + versioning + VERSION_NEUTRAL health).                      |
| 6   | api: entities, relations, hand-written init migration, data source, seed                   |          5–6 | Mapping snake_case columns, getting migration SQL to match entities exactly, MySQL quirks (DECIMAL as string, timezone).             |
| 7   | api: auth (register/login/refresh), JWT guard, roles guard, decorators + tests             |          5–6 | Two token types, query-token exception for SSE, unit tests.                                                                          |
| 8   | api: servers module (transactional order, idempotency, state transitions, history) + tests |         8–10 | The core domain: transaction, unique-index-based idempotency with race handling, compare-and-set transitions, 409 mapping.           |
| 9   | api: RabbitMQ publisher + status consumer + SSE endpoint                                   |          5–6 | Exchange design, exclusive queue per instance, RxJS stream filtered per user.                                                        |
| 10  | api: support module (search with join, report with QueryBuilder)                           |          3–4 | QueryBuilder syntax, raw results typing.                                                                                             |
| 11  | api: e2e tests with supertest                                                              |            3 | Building a test module with mocked edges but real guards and pipes.                                                                  |
| 12  | worker: topology (retry queue with TTL, DLX, DLQ), consumer with manual ack/nack           |          6–8 | The trickiest RabbitMQ part; needs experiments in the management UI.                                                                 |
| 13  | worker: idempotent handler, simulator, tests with mocked channel                           |          5–6 | Compare-and-set per step, test of redelivery.                                                                                        |
| 14  | Dockerfiles (5), multi-stage with pnpm fetch/deploy, non-root, .dockerignore               |          6–8 | pnpm in Docker has sharp edges (store location, corepack version, deploy of workspace deps).                                         |
| 15  | docker-compose.yml with healthchecks and migrate job; dev override with hot reload         |          4–5 | Startup ordering, MySQL auth plugin, RabbitMQ volume permissions, polling on Windows.                                                |
| 16  | panel (Vue): router, Pinia stores, i18n, views, SSE, SCSS/BEM, tests                       |        14–18 | Four screens, live updates, token refresh for EventSource, two languages.                                                            |
| 17  | site (Nuxt): SSR plans page, SEO, register, proxy route, tests                             |          6–8 | SSR data flow and runtime config (internal vs public URL) are new to most people.                                                    |
| 18  | support (React): router, TanStack Query, forms with zod, 4 pages, tests                    |        12–16 | Query keys and invalidation, form validation, retry mutation.                                                                        |
| 19  | Docs: requirements, estimates, 7 ADRs, README with diagrams and reading route              |          6–8 | Writing down decisions takes as long as making them.                                                                                 |
| 20  | End-to-end verification and fixes (compose up, manual scenarios, DLQ check)                |          4–6 | Integration bugs show up only when everything runs together.                                                                         |
|     | **Total**                                                                                  | **~106–136** | About 3–3.5 weeks of focused work.                                                                                                   |

## Assumptions

- No real virtualization: the worker only simulates delays and failures.
- No CI/CD pipeline, no production deployment, no monitoring.
- Design is functional, built on shared CSS variables, no design review rounds.

## Risks that would move the numbers up

- First contact with RabbitMQ dead-lettering: +4 h for experiments.
- Docker on Windows (file watching, volume permissions): +2–4 h.
- Switching the refresh-token approach to server-side rotation: +6 h (table, revocation, tests).
