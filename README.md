# MiniCloud

A tiny cloud platform built to **learn a full TypeScript stack by reading code**:
a customer orders a virtual server, the system creates it asynchronously, and
a support engineer sees everything in their console.

TypeScript · Node.js 22 · NestJS · TypeORM · MySQL · RabbitMQ · Docker / compose ·
Vue 3 + Pinia · Nuxt 3 · React 18 + TanStack Query · pnpm workspaces

Every file starts with a short header (what it is, who calls it, where it
fits), and non-trivial places explain _why_. Nothing is virtualized for real:
the worker simulates delays and failures.

---

## System diagram

```
                ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
                │  site :3001  │  │ panel :8081  │  │support :8082 │
                │  Nuxt SSR    │  │ Vue SPA      │  │ React SPA    │
                └──────┬───────┘  └──────┬───────┘  └──────┬───────┘
                       │ HTTP /api/v1    │ HTTP + SSE       │ HTTP
                       ▼                 ▼                  ▼
                ┌─────────────────────────────────────────────────┐
                │                  api :3000 (NestJS)             │
                │ auth · users · plans · servers · support · SSE  │
                └───┬──────────────────────┬──────────────────▲───┘
            TypeORM │      server.provision│      server.status│
                    ▼        (commands)    ▼        (events)   │
             ┌────────────┐        ┌────────────────────────────┴──┐
             │ MySQL 8.4  │        │          RabbitMQ 4           │
             │            │        │ minicloud.commands → worker   │
             │            │        │ minicloud.events → every api  │
             └─────▲──────┘        │ retry queue (TTL) · DLQ       │
                   │               └───────┬──────────▲────────────┘
                   │ TypeORM               │ consume  │ publish server.status
                   │                ┌──────▼──────────┴──┐
                   └────────────────│  worker (NestJS)   │
                                    │  standalone app    │
                                    └────────────────────┘

 Live status path: worker → RabbitMQ (minicloud.events) → api → SSE → panel
```

## The path of one server order

1. **panel** `apps/panel/src/views/OrderView.vue`: the user picks a plan and a name.
   The view generates an Idempotency-Key once per order and calls the store.
2. **panel** `apps/panel/src/stores/servers.ts#order` → `packages/api-client/src/client.ts#servers.create`:
   `POST /api/v1/servers` with `Idempotency-Key`.
3. **nginx** `apps/panel/nginx.conf`: proxies `/api/` to `api:3000` (same origin, no CORS).
4. **api** `apps/api/src/common/auth/jwt-auth.guard.ts`: verifies the JWT, puts the payload on `request.user`;
   `roles.guard.ts` checks roles; `ValidationPipe` validates `CreateServerDto`.
5. **api** `apps/api/src/servers/servers.controller.ts#create` → `servers.service.ts#order`:
   checks the key, then in **one transaction** inserts the `servers` row (`pending`)
   and the first `server_events` row.
6. **api** `apps/api/src/messaging/rabbit.service.ts#publishCommand`: publishes
   `server.provision` to `minicloud.commands`, answers **202 Accepted**.
7. **worker** `apps/worker/src/provisioning/server-command.consumer.ts#onMessage`:
   receives the message (prefetch 5, manual ack).
8. **worker** `server-command.handler.ts#provision`: compare-and-set `pending → provisioning`,
   `simulator.ts` waits 2–5 s (30% failure), then `provisioning → running` with an IP.
   Each step writes a `server_events` row and publishes `server.status`.
   On failure: retry queue with 5 s TTL, after 3 attempts `failed` + DLQ.
9. **api** `rabbit.service.ts`: its exclusive queue receives `server.status`,
   pushes it into `statusEvents$`; `servers.controller.ts#stream` filters by owner
   and writes `data: {...}` to the SSE response.
10. **panel** `stores/servers.ts#connectStream`: `EventSource` receives the event,
    `applyStatusEvent` updates the list, the badge turns green.

## Reading route (one evening)

| #   | Open                                                                       | What you learn                                                                          |
| --- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | `packages/contracts/src/*.ts`                                              | The whole domain in 150 lines: statuses and the state machine, DTO shapes, queue names. |
| 2   | `docs/adr/0001` … `0007`                                                   | Why it is built this way. Short.                                                        |
| 3   | `apps/api/src/main.ts`, `configure-app.ts`, `app.module.ts`                | How a Nest app is assembled: prefix, versioning, pipes, filter, guards.                 |
| 4   | `apps/api/src/common/auth/*`, `auth/auth.service.ts`                       | JWT access/refresh, global guards, roles from the token.                                |
| 5   | `apps/api/src/servers/entities/*`, `database/migrations/*`                 | TypeORM entities, relations, a hand-written migration.                                  |
| 6   | `apps/api/src/servers/servers.service.ts` + `.spec.ts`                     | Transactions, idempotency, compare-and-set transitions, unit tests with mocks.          |
| 7   | `apps/api/src/messaging/rabbit.service.ts`, `servers.controller.ts#stream` | Publishing commands, consuming events, SSE.                                             |
| 8   | `apps/worker/src/rabbit/rabbit.service.ts`                                 | Exchanges, queues, DLX, TTL retry queue, prefetch.                                      |
| 9   | `apps/worker/src/provisioning/*` + `.spec.ts`                              | ack/nack/retry, idempotent handler, redelivery test.                                    |
| 10  | `apps/api/src/support/support.service.ts`                                  | QueryBuilder: join search and a GROUP BY report.                                        |
| 11  | `packages/api-client/src/client.ts`                                        | One typed client for three frontends, token refresh.                                    |
| 12  | `apps/panel/src/stores/*`, `views/ServersView.vue`                         | Vue 3, Pinia options stores, i18n, SSE in the browser.                                  |
| 13  | `apps/site/pages/index.vue`, `server/api/v1/[...path].ts`                  | Nuxt SSR with useAsyncData, SEO meta, a proxy route.                                    |
| 14  | `apps/support/src/pages/ServersPage.tsx`, `ServerPage.tsx`                 | TanStack Query, react-hook-form + zod, mutations and invalidation.                      |
| 15  | `apps/api/Dockerfile`, `docker-compose.yml`                                | Multi-stage images, pnpm in Docker, healthchecks, startup order.                        |

Tip: the "load a list" code in panel, site and support has a comment comparing
the three approaches. Read them side by side.

## Run it

### Everything in Docker

```bash
cp .env.example .env    # optional, defaults work
docker compose up --build
```

| URL                              | What                                        |
| -------------------------------- | ------------------------------------------- |
| http://localhost:3001            | site: plans and registration                |
| http://localhost:8081            | panel: customer UI                          |
| http://localhost:8082            | support console                             |
| http://localhost:3000/api/docs   | Swagger / OpenAPI                           |
| http://localhost:3000/api/health | healthcheck                                 |
| http://localhost:15672           | RabbitMQ management (minicloud / minicloud) |

Demo users (created by the seed): `customer@minicloud.local` and
`support@minicloud.local`, password `password123`.

Hot reload inside containers:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Want to see retries and the dead-letter queue? Start with
`PROVISION_FAILURE_RATE=1` in `.env`, order a server, and watch
`worker.server-commands.retry` and `.dlq` in the management UI. Then retry it
from the support console.

Wipe all data: `docker compose down -v`.

### Locally with pnpm

Requires Node 22+ and corepack (`corepack enable`). The repo pins pnpm 9.

```bash
pnpm install
docker compose up -d mysql rabbitmq migrate   # infrastructure + schema + seed
pnpm dev                                      # builds shared packages, then runs every app in watch mode
```

The api and worker default to `localhost` for MySQL and RabbitMQ, so no
env file is needed. Vite dev servers proxy `/api` to `localhost:3000`.

### Checks

```bash
pnpm typecheck   # every package
pnpm test        # jest (api, worker), vitest (packages, panel, site, support)
pnpm lint        # one ESLint flat config for the whole repo
pnpm build
```

## Repository layout

```
apps/
  api/        NestJS REST API, TypeORM, migrations, seed, SSE
  worker/     NestJS standalone RabbitMQ consumer, simulated provisioning
  site/       Nuxt 3 SSR storefront
  panel/      Vue 3 + Vite customer panel
  support/    React 18 + Vite support console
packages/
  contracts/  shared types, state machine, queue names (single source of truth)
  api-client/ typed fetch client used by all three frontends
  ui-tokens/  shared CSS variables
docs/
  requirements.md  user stories with acceptance criteria
  estimates.md     task breakdown with hours
  adr/             architecture decision records
```
