# Как читать этот проект

Главное правило: читать не по папкам, а **по пути одного заказа сервера**.
Сначала увидеть систему живьём, потом пройти один запрос насквозь, и только
потом смотреть вширь по технологиям. Иначе легко утонуть в 130 файлах.

Весь маршрут занимает примерно 4–5 часов: один вечер, или два, если честно
делать эксперименты из шага 7.

> Не открывай файл, пока не знаешь, какой вопрос хочешь ему задать.

---

## 🚀 Шаг 0. Запустить и потыкать (20 мин)

```bash
docker compose up --build
```

- Зайди в панель (http://localhost:8081) под `customer@minicloud.local` /
  `password123`, закажи сервер и посмотри, как статус сам ползёт
  `pending → provisioning → running`.
- Открой RabbitMQ UI (http://localhost:15672, `minicloud` / `minicloud`),
  вкладки **Exchanges** и **Queues**. Это карта, по которой дальше идёшь в коде.
- Открой Swagger (http://localhost:3000/api/docs): весь API на одной странице.

Зачем: когда потом читаешь `publishCommand`, ты уже видел, куда улетает сообщение.

## 🧠 Шаг 1. Словарь домена (15 мин)

`packages/contracts/src/`, всего пять файлов:

- `server-status.ts`: **главный файл проекта**. Машина состояний и есть весь
  бизнес. Нарисуй её на бумажке.
- `messaging.ts`: имена exchange'ей, очередей и routing keys. Сверь с тем, что
  видел в RabbitMQ UI.
- `api.ts`, `server.ts`: формы запросов, ответов и ошибок.

После этого ты знаешь все существительные и глаголы системы.

## 🧵 Шаг 2. Один заказ насквозь (1–1,5 ч), ядро чтения

Иди по пунктам раздела «Путь одного заказа сервера» в [README](README.md). Ориентиры:

1. **Panel**: `apps/panel/src/views/OrderView.vue`, затем
   `apps/panel/src/stores/servers.ts#order`, затем `packages/api-client/src/client.ts`.
   Где рождается Idempotency-Key и почему он живёт дольше одного клика?
2. **Вход в api**: `apps/api/src/main.ts`, затем `configure-app.ts`, затем
   `app.module.ts`. Здесь собирается конвейер запроса: guard → pipe →
   controller → filter.
3. **Охрана**: `apps/api/src/common/auth/jwt-auth.guard.ts` и `roles.guard.ts`.
   Откуда берётся `request.user`? Почему SSE-маршрут принимает токен в URL?
4. **Ядро**: `apps/api/src/servers/servers.service.ts`, методы `order` и
   `transition`. Самый плотный файл, читай медленно:
   - транзакция «сервер + событие»;
   - гонка двух одинаковых Idempotency-Key, которую разруливает уникальный индекс;
   - compare-and-set `UPDATE ... WHERE status = :from`;
   - публикация **после** коммита с ожиданием publisher confirm и честно
     задокументированная дыра (outbox, ADR-0001).
5. **Воркер**: `apps/worker/src/rabbit/rabbit.service.ts` (схема топологии в
   шапке), затем `provisioning/server-command.consumer.ts` (ack / retry / nack),
   затем `provisioning/server-command.handler.ts` (идемпотентность).
6. **Обратный путь**: `apps/api/src/messaging/rabbit.service.ts` (эксклюзивная
   очередь, `statusEvents$`, confirm-канал и переподключение), затем `servers.controller.ts#stream`, затем
   `apps/panel/src/stores/servers.ts#connectStream`.

После этого шага понятно 80% архитектуры.

## 🔍 Шаг 3. Тесты как спецификация (30 мин)

Тесты короткие и сформулированы как правила:

- `apps/worker/src/provisioning/server-command.consumer.spec.ts`: «двойная
  доставка не создаёт сервер дважды», ретрай, DLQ. Лучшее объяснение ack/nack
  во всём репо.
- `apps/api/src/servers/servers.service.spec.ts`: идемпотентность, 409, 404
  вместо 403.
- `apps/api/test/app.e2e-spec.ts`: как поднять настоящие guards и pipes с
  замоканными краями.

## 🗄️ Шаг 4. База (20 мин)

- `apps/api/src/database/migrations/…-InitSchema.ts`: читай SQL рядом с
  `entities/*.entity.ts` и сопоставляй колонки. Следом `…-ServersOwnerCreatedIndex.ts`:
  индекс, добавленный отдельной миграцией после EXPLAIN.
- `apps/worker/src/entities/`: та же таблица, но «урезанная» сущность.
  Подумай, почему так.
- `apps/api/src/support/support.service.ts`: QueryBuilder с join и GROUP BY.
- [ADR-0004](docs/adr/0004-typeorm-migrations.md): зачем всё это вместо `synchronize`.

## 🎨 Шаг 5. Три фронта рядом (40 мин)

Открой три файла рядом (split view) и сравни, как каждый грузит список:

| Файл                                     | Подход                                                     |
| ---------------------------------------- | ---------------------------------------------------------- |
| `apps/panel/src/stores/servers.ts`       | Pinia: сам грузишь, сам хранишь, сам патчишь по SSE        |
| `apps/site/pages/index.vue`              | Nuxt: грузит сервер при SSR, браузер получает готовый HTML |
| `apps/support/src/pages/ServersPage.tsx` | TanStack Query: кэш сам решает, когда перезапросить        |

В каждом лежит комментарий-сравнение. Это самая ценная часть для понимания
«зачем три фреймворка». Дальше:

- `apps/support/src/pages/ServerPage.tsx`: мутация retry и инвалидация запросов;
- `apps/site/pages/register.vue` + `apps/site/server/api/v1/[...path].ts`:
  прокси через сервер Nuxt.

## 🐳 Шаг 6. Инфраструктура (30 мин)

- `apps/api/Dockerfile`: эталон, остальные Dockerfile его повторяют. Прочитай
  стадии и ответь себе, что окажется в финальном образе.
- `docker-compose.yml`: проследи цепочку `depends_on` с healthcheck и `migrate`.
- `docker-compose.dev.yml`: как override поверх базового файла даёт hot reload.

## 🧪 Шаг 7. Ломать (так усваивается лучше всего)

1. **DLQ вживую.** Поставь `PROVISION_FAILURE_RATE=1` в `.env`, выполни
   `docker compose up -d worker`, закажи сервер. В RabbitMQ UI сообщение
   прыгнет в `worker.server-commands.retry`, потом в `.dlq`. Потом зайди в
   консоль поддержки (http://localhost:8082, `support@minicloud.local`), верни
   долю сбоев и нажми **Retry provisioning**.
2. **Убить воркер посреди работы.** Закажи сервер и сразу выполни
   `docker compose stop worker`. Сообщение было unacked и вернётся в очередь;
   после `docker compose start worker` работа доделается, сервер не задвоится.
3. **Поменять машину состояний.** Убери в `packages/contracts/src/server-status.ts`
   переход `running → stopping` и запусти `pnpm build:packages && pnpm test`.
   Увидишь, как правило из одного файла разъезжается по трём приложениям.
4. **Отправить мусор.** Пошли `curl` с невалидным телом на
   `POST /api/v1/auth/register` и получи единый формат ошибки из
   `apps/api/src/common/all-exceptions.filter.ts`.
5. **Двойной клик.** Отправь два `POST /api/v1/servers` с одним заголовком
   `Idempotency-Key`. В ответ придёт один и тот же сервер.
6. **Уронить брокер.** `docker compose stop rabbitmq`: `/api/health` станет
   503 `degraded`, заказ вернёт ошибку вместо 202 (а строка в `pending`
   останется: это та самая дыра из ADR-0001). `docker compose start rabbitmq`:
   в пределах 30 секунд api и воркер переподключатся сами, health снова 200.

## 📚 Когда читать документацию

- [ADR](docs/adr/): каждый вместе с кодом, к которому он относится, а не все
  заранее. Например, ADR-0002 открывай вместе с `apps/worker/src/rabbit/rabbit.service.ts`.
- [requirements.md](docs/requirements.md): как чек-лист «а где это реализовано».
- [estimates.md](docs/estimates.md): если интересно, сколько такое стоит сделать.

---

Если какой-то порт на хосте уже занят (например, твоим собственным
dev-сервером), открывай `http://127.0.0.1:<порт>` или поменяй левую часть
маппинга `ports` в `docker-compose.yml`.
