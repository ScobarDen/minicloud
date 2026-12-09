# MiniCloud

Маленькая облачная платформа, сделанная, чтобы **изучить полный TypeScript-стек по коду**:
клиент заказывает виртуальный сервер, система создаёт его асинхронно, а
сотрудник поддержки видит всё в своей консоли.

TypeScript · Node.js 22 · NestJS · TypeORM · MySQL · RabbitMQ · Docker / compose ·
Vue 3 + Pinia · Nuxt 3 · React 18 + TanStack Query · pnpm workspaces

Каждый файл начинается с короткой шапки: что это, кто его вызывает, где его
место в системе. В нетривиальных местах объяснено _почему_ сделано так.
Настоящей виртуализации нет: воркер имитирует задержки и сбои.

---

## Схема системы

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
                    ▼        (команды)     ▼        (события)  │
             ┌────────────┐        ┌────────────────────────────┴──┐
             │ MySQL 8.4  │        │          RabbitMQ 4           │
             │            │        │ minicloud.commands → worker   │
             │            │        │ minicloud.events → каждый api │
             └─────▲──────┘        │ retry-очередь (TTL) · DLQ     │
                   │               └───────┬──────────▲────────────┘
                   │ TypeORM               │ consume  │ publish server.status
                   │                ┌──────▼──────────┴──┐
                   └────────────────│  worker (NestJS)   │
                                    │  standalone app    │
                                    └────────────────────┘

 Путь живого статуса: worker → RabbitMQ (minicloud.events) → api → SSE → panel
```

## Путь одного заказа сервера

1. **panel** `apps/panel/src/views/OrderView.vue`: пользователь выбирает тариф и имя.
   View генерирует Idempotency-Key один раз на заказ и вызывает store.
2. **panel** `apps/panel/src/stores/servers.ts#order` → `packages/api-client/src/client.ts#servers.create`:
   `POST /api/v1/servers` с заголовком `Idempotency-Key`.
3. **nginx** `apps/panel/nginx.conf`: проксирует `/api/` на `api:3000` (тот же origin, без CORS).
4. **api** `apps/api/src/common/auth/jwt-auth.guard.ts`: проверяет JWT и кладёт payload в `request.user`;
   `roles.guard.ts` проверяет роль; `ValidationPipe` валидирует `CreateServerDto`.
5. **api** `apps/api/src/servers/servers.controller.ts#create` → `servers.service.ts#order`:
   проверяет ключ, затем в **одной транзакции** вставляет строку `servers` (`pending`)
   и первую строку `server_events`.
6. **api** `apps/api/src/messaging/rabbit.service.ts#publishCommand`: публикует
   `server.provision` в `minicloud.commands` и отвечает **202 Accepted**.
7. **worker** `apps/worker/src/provisioning/server-command.consumer.ts#onMessage`:
   получает сообщение (prefetch 5, ручной ack).
8. **worker** `server-command.handler.ts#provision`: compare-and-set `pending → provisioning`,
   `simulator.ts` ждёт 2–5 с (30% сбоев), затем `provisioning → running` с IP.
   Каждый шаг пишет строку в `server_events` и публикует `server.status`.
   При сбое сообщение уходит в retry-очередь с TTL 5 с, после 3 попыток сервер
   получает статус `failed`, а сообщение уходит в DLQ.
9. **api** `rabbit.service.ts`: его эксклюзивная очередь получает `server.status`
   и пушит событие в `statusEvents$`; `servers.controller.ts#stream` фильтрует по владельцу
   и пишет `data: {...}` в SSE-ответ.
10. **panel** `stores/servers.ts#connectStream`: `EventSource` получает событие,
    `applyStatusEvent` обновляет список, бейдж становится зелёным.

## Маршрут чтения (на один вечер)

Подробная пошаговая инструкция с вопросами к коду и экспериментами лежит в
[HOW_TO_READ.md](HOW_TO_READ.md). Ниже краткая версия.

Готовишься к собеседованию? В `study/` лежит учебник на VitePress: основы,
JS/TS, бэкенд, базы данных, очереди, фронтенд, Docker и вопросы с собеседований,
всё с привязкой к коду MiniCloud. Запуск: `pnpm study` (откроется
http://localhost:5190). Онлайн-версия: https://scobarden.github.io/minicloud/

| #   | Что открыть                                                                | Что поймёшь                                                                       |
| --- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | `packages/contracts/src/*.ts`                                              | Весь домен в 150 строках: статусы и машина состояний, формы DTO, имена очередей.  |
| 2   | `docs/adr/0001` … `0007`                                                   | Почему всё устроено именно так. Коротко.                                          |
| 3   | `apps/api/src/main.ts`, `configure-app.ts`, `app.module.ts`                | Как собирается Nest-приложение: префикс, версионирование, pipes, filter, guards.  |
| 4   | `apps/api/src/common/auth/*`, `auth/auth.service.ts`                       | JWT access/refresh, глобальные guards, роль из токена.                            |
| 5   | `apps/api/src/servers/entities/*`, `database/migrations/*`                 | Сущности TypeORM, связи, миграции, написанные руками.                             |
| 6   | `apps/api/src/servers/servers.service.ts` + `.spec.ts`                     | Транзакции, идемпотентность, переходы через compare-and-set, unit-тесты с моками. |
| 7   | `apps/api/src/messaging/rabbit.service.ts`, `servers.controller.ts#stream` | Публикация команд с publisher confirms, приём событий, переподключение, SSE.      |
| 8   | `apps/worker/src/rabbit/rabbit.service.ts`                                 | Exchanges, очереди, DLX, retry-очередь с TTL, prefetch.                           |
| 9   | `apps/worker/src/provisioning/*` + `.spec.ts`                              | ack/nack/retry, идемпотентный обработчик, тест повторной доставки.                |
| 10  | `apps/api/src/support/support.service.ts`                                  | QueryBuilder: поиск с join и отчёт с GROUP BY.                                    |
| 11  | `packages/api-client/src/client.ts`                                        | Один типизированный клиент на три фронта, обновление токена.                      |
| 12  | `apps/panel/src/stores/*`, `views/ServersView.vue`                         | Vue 3, Pinia в options-стиле, i18n, SSE в браузере.                               |
| 13  | `apps/site/pages/index.vue`, `server/api/v1/[...path].ts`                  | Nuxt SSR с useAsyncData, SEO-мета, прокси-маршрут.                                |
| 14  | `apps/support/src/pages/ServersPage.tsx`, `ServerPage.tsx`                 | TanStack Query, react-hook-form + zod, мутации и инвалидация.                     |
| 15  | `apps/api/Dockerfile`, `docker-compose.yml`                                | Multi-stage образы, pnpm в Docker, healthchecks, порядок запуска.                 |

Совет: код загрузки списка в panel, site и support снабжён комментарием,
который сравнивает три подхода. Читай их рядом.

## Как запустить

### Всё в Docker

```bash
cp .env.example .env    # необязательно, значения по умолчанию рабочие
docker compose up --build
```

| URL                              | Что там                                     |
| -------------------------------- | ------------------------------------------- |
| http://localhost:3001            | site: тарифы и регистрация                  |
| http://localhost:8081            | panel: интерфейс клиента                    |
| http://localhost:8082            | консоль поддержки                           |
| http://localhost:3000/api/docs   | Swagger / OpenAPI                           |
| http://localhost:3000/api/health | healthcheck                                 |
| http://localhost:15672           | RabbitMQ management (minicloud / minicloud) |

Демо-пользователи (создаёт seed): `customer@minicloud.local` и
`support@minicloud.local`, пароль `password123`.

Если какой-то порт на хосте уже занят другим процессом (например, твоим
собственным dev-сервером на 8081), открывай `http://127.0.0.1:<порт>` или
поменяй левую часть маппинга `ports` в `docker-compose.yml`.

Hot reload внутри контейнеров:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Хочешь посмотреть на ретраи и dead-letter-очередь? Поставь
`PROVISION_FAILURE_RATE=1` в `.env`, закажи сервер и наблюдай за
`worker.server-commands.retry` и `.dlq` в management UI. Потом перезапусти
создание из консоли поддержки.

Стереть все данные: `docker compose down -v`.

### Локально через pnpm

Нужны Node 22+ и corepack (`corepack enable`). Репозиторий закрепляет pnpm 9.

```bash
pnpm install
docker compose up -d mysql rabbitmq migrate   # инфраструктура + схема + seed
pnpm dev                                      # собирает общие пакеты и запускает все приложения в watch-режиме
```

api и worker по умолчанию ходят в MySQL и RabbitMQ на `localhost`, так что
env-файл не нужен. Dev-серверы Vite проксируют `/api` на `localhost:3000`.

### Проверки

```bash
pnpm typecheck   # все пакеты
pnpm test        # jest (api, worker), vitest (packages, panel, site, support)
pnpm lint        # один ESLint flat config на весь репозиторий
pnpm build
```

## Структура репозитория

```
apps/
  api/        REST API на NestJS, TypeORM, миграции, seed, SSE
  worker/     standalone-приложение NestJS: потребитель RabbitMQ, имитация создания серверов
  site/       витрина на Nuxt 3 с SSR
  panel/      панель клиента на Vue 3 + Vite
  support/    консоль поддержки на React 18 + Vite
packages/
  contracts/  общие типы, машина состояний, имена очередей (единый источник правды)
  api-client/ типизированный fetch-клиент для всех трёх фронтов
  ui-tokens/  общие CSS-переменные
docs/
  requirements.md  user stories с критериями приёмки
  estimates.md     разбивка на задачи с оценкой в часах
  adr/             architecture decision records
```
