# Проектирование API

API — это контракт, который потом годами нельзя сломать. В вакансии прямо написано «понимание принципов построения API», поэтому спросят: как называть ресурсы, какие коды возвращать, как делать пагинацию, версионирование, идемпотентность и асинхронные операции, и чем REST отличается от GraphQL и gRPC.

## REST

REST (Representational State Transfer) — архитектурный стиль: всё — **ресурсы** с адресами (URI), над которыми выполняются стандартные методы HTTP. Сервер не хранит состояние клиента между запросами (stateless), ответы можно кэшировать.

### Ресурсы и именование

- Существительные во множественном числе: `/servers`, `/users`. Не `/getServers`, не `/createServer` — глагол уже в методе.
- Идентификатор — сегмент пути: `/servers/{id}`.
- Вложенность — для явной принадлежности и не глубже одного-двух уровней: `/servers/{id}/events`. Дальше лучше фильтр: `/events?serverId=...`.
- kebab-case в путях, camelCase в JSON (или snake_case — главное, единообразно).
- Действия, которые не ложатся на CRUD, — подресурс-«глагол»: `POST /servers/{id}/start`. Это нормальный компромисс, а не грех.

```text
GET    /api/v1/servers              список (с пагинацией)
POST   /api/v1/servers              создать
GET    /api/v1/servers/{id}         один
PATCH  /api/v1/servers/{id}         частично обновить
DELETE /api/v1/servers/{id}         удалить
GET    /api/v1/servers/{id}/events  история (вложенный ресурс)
POST   /api/v1/servers/{id}/start   действие
```

### Модель зрелости Ричардсона

| Уровень | Что есть                                               | Пример                                   |
| ------- | ------------------------------------------------------ | ---------------------------------------- |
| 0       | один URL, всё через POST (RPC поверх HTTP)             | `POST /api` с `{"action":"getServer"}`   |
| 1       | ресурсы                                                | `POST /servers/42`                       |
| 2       | ресурсы + HTTP-методы + коды ответов                   | `GET /servers/42` → 200/404              |
| 3       | + HATEOAS: ответ содержит ссылки на доступные действия | `"_links": {"stop": "/servers/42/stop"}` |

**HATEOAS** (Hypermedia As The Engine Of Application State) — клиент узнаёт, что можно сделать дальше, из ссылок в ответе. В теории красиво, на практике почти все публичные API живут на уровне 2. На собесе так и говори: «уровень 2, HATEOAS знаю, но редко окупается».

## Коды ответов на типовые операции

| Операция                      | Успех                                   | Типовые ошибки                      |
| ----------------------------- | --------------------------------------- | ----------------------------------- |
| `GET /items`                  | 200 + список (пустой список — тоже 200) | 400 (кривые фильтры)                |
| `GET /items/{id}`             | 200                                     | 404                                 |
| `POST /items` (синхронно)     | 201 + тело + `Location`                 | 400/422, 409 (дубликат)             |
| `POST /items` (асинхронно)    | 202 + ресурс со статусом                | 400, 409                            |
| `PUT /items/{id}`             | 200 + тело или 204                      | 400, 404, 409                       |
| `PATCH /items/{id}`           | 200 + тело                              | 400, 404, 409, 412 (ETag не совпал) |
| `DELETE /items/{id}`          | 204 (или 202, если асинхронно)          | 404, 409                            |
| Действие `POST /items/{id}/x` | 200 или 202                             | 409 (нельзя в текущем состоянии)    |
| Любая                         | —                                       | 401, 403, 429, 500, 503             |

## Формат ошибок

Ошибки должны быть **одной формы** на всё API — клиенту не придётся гадать. Стандарт — RFC 9457 «Problem Details for HTTP APIs» (заменил RFC 7807), `Content-Type: application/problem+json`:

```json
{
  "type": "https://api.example.com/problems/invalid-transition",
  "title": "Invalid status transition",
  "status": 409,
  "detail": "Cannot stop a server in status pending",
  "instance": "/api/v1/servers/5f0c.../stop",
  "errors": [{ "pointer": "#/name", "detail": "must be 3-32 chars" }]
}
```

`type` — URI типа проблемы (стабильный машиночитаемый код), `title` — короткое описание типа, `detail` — про этот конкретный случай, `instance` — где случилось. Можно добавлять свои поля-расширения.

В MiniCloud не problem+json, а свой конверт `ApiError` из `@minicloud/contracts` — та же идея, другие имена полей:

```ts
export interface ApiError {
  statusCode: number;
  error: string;
  message: string;
  details?: string[]; // сообщения валидации по полям, в ответах 400
  path: string;
  timestamp: string;
}
```

Его строит единственный глобальный `AllExceptionsFilter`: ошибки `ValidationPipe` → 400 с `details`, доменная `InvalidStatusTransitionError` → 409, любое `HttpException` — как есть, а всё неизвестное → 500 с безликим «Something went wrong» (стек только в лог, не клиенту).

::: warning
Никогда не отдавай клиенту стектрейс и текст SQL-ошибки: это утечка структуры БД и версии библиотек. Для 500 — общий текст и correlation id для поиска в логах.
:::

## Валидация входа

Валидировать **на сервере всегда**, даже если фронт уже проверил: запрос можно отправить curl'ом. Уровни:

1. **Синтаксис/схема** — типы, длины, форматы (DTO + class-validator, zod, JSON Schema) → 400.
2. **Бизнес-правила** — тариф существует, статус позволяет действие → 404/409/422.
3. **Права** — твой ли это ресурс → 404/403.

```ts
export class CreateServerDto implements CreateServerRequest {
  @Matches(/^[a-z0-9][a-z0-9-]{2,31}$/, {
    message: 'name must be 3-32 chars: lowercase letters, digits, dashes',
  })
  name: string;

  @IsString()
  @MaxLength(32)
  planId: string;
}
```

Принцип «будь строг к входу»: неизвестные поля лучше отклонять (`forbidNonWhitelisted`), чем молча игнорировать — клиент узнает об опечатке `planid`, а не получит странный результат.

## Пагинация

| Что                       | Offset (`?page=3&limit=20`)                           | Cursor / keyset (`?after=<token>&limit=20`)                                  |
| ------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| SQL                       | `LIMIT 20 OFFSET 40`                                  | `WHERE (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT 20` |
| Переход на страницу N     | да                                                    | нет, только вперёд/назад                                                     |
| «Страница 3 из 12», total | да (но `COUNT(*)` тоже стоит денег)                   | обычно нет                                                                   |
| Цена глубоких страниц     | растёт: БД читает и выбрасывает OFFSET строк          | постоянная (идём по индексу)                                                 |
| Вставки во время листания | элементы «съезжают»: дубли и пропуски                 | стабильно                                                                    |
| Когда                     | админки, таблицы с номерами страниц, небольшие списки | ленты, бесконечный скролл, большие таблицы, экспорт                          |

```ts
// Keyset: курсор — это (createdAt, id) последнего элемента, закодированные в base64
const qb = repo
  .createQueryBuilder('e')
  .orderBy('e.createdAt', 'DESC')
  .addOrderBy('e.id', 'DESC')
  .take(limit + 1); // +1, чтобы узнать, есть ли следующая страница
if (cursor) {
  const { createdAt, id } = decodeCursor(cursor);
  qb.where('(e.createdAt, e.id) < (:createdAt, :id)', { createdAt, id });
}
const rows = await qb.getMany();
const hasMore = rows.length > limit;
const items = rows.slice(0, limit);
const nextCursor = hasMore ? encodeCursor(items.at(-1)!) : null;
```

::: warning
Сортировка для курсора должна быть **уникальной**: только по `createdAt` нельзя — у двух записей может быть одинаковое время. Добавляй `id` как tie-breaker и делай составной индекс `(created_at, id)`. Подробнее — в [Индексы](/data/indexes).
:::

Всегда ограничивай `limit` сверху: иначе `?limit=1000000` выгрузит таблицу.

## Фильтрация, сортировка, поля

```text
GET /servers?status=running&planId=starter       фильтр по полям
GET /servers?q=web                               полнотекстовый/подстрочный поиск
GET /servers?sort=-createdAt,name                сортировка: минус = DESC
GET /servers?fields=id,name,status               sparse fieldsets
GET /servers?createdFrom=2026-01-01              диапазоны
```

Сортировать и фильтровать — только по полям из белого списка (и с индексами), иначе пользователь закажет `sort=` по неиндексированной колонке и положит БД. Имя колонки нельзя подставлять в SQL из query-строки — это SQL-инъекция; маппи через словарь.

## Версионирование

| Способ     | Пример                                         | Плюсы                                                              | Минусы                                    |
| ---------- | ---------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------- |
| URI        | `/api/v1/servers`                              | видно в логах, ссылках, devtools; прокси маршрутизирует тривиально | у ресурса несколько URL                   |
| Заголовок  | `X-API-Version: 2` / `Api-Version: 2026-12-01` | чистые URL                                                         | невидимо, неудобно тестировать в браузере |
| Media type | `Accept: application/vnd.minicloud.v2+json`    | «по-REST'овски», версия на уровне представления                    | сложно, мало кто так делает               |
| Query      | `?version=2`                                   | просто                                                             | смешивается с фильтрами, мешает кэшу      |

Главное — **не версия, а дисциплина**: добавляющие изменения (новое необязательное поле, новый эндпоинт) не ломают клиентов и остаются в текущей версии. Новая мажорная версия — только для ломающих: удалили/переименовали поле, поменяли тип или смысл, ужесточили валидацию.

## Идемпотентность POST

Сеть ненадёжна: клиент отправил «создай сервер», ответ потерялся по таймауту, клиент повторил — и у пользователя два сервера и двойной счёт. Решение — заголовок `Idempotency-Key` (так делают Stripe и другие платёжные API):

1. Клиент генерирует UUID на **одно намерение** пользователя и шлёт его во всех повторах.
2. Сервер сохраняет ключ вместе с результатом. Повтор с тем же ключом возвращает первый результат и ничего не создаёт.
3. Гонку двух параллельных запросов закрывает **уникальный индекс в БД**, а не проверка в коде.

```mermaid
sequenceDiagram
    participant C as Клиент
    participant A as api
    participant DB as MySQL
    C->>A: POST /servers, Idempotency-Key: k1
    A->>DB: SELECT ... WHERE owner_id=? AND idempotency_key='k1'
    DB-->>A: пусто
    A->>DB: INSERT servers (..., idempotency_key='k1')
    A--xC: 202 (ответ потерялся)
    C->>A: POST /servers, Idempotency-Key: k1 (повтор)
    A->>DB: SELECT ... idempotency_key='k1'
    DB-->>A: найден сервер
    A-->>C: 202 тот же сервер
```

```ts
// Проверка: есть ли уже результат с этим ключом
if (idempotencyKey) {
  const existing = await this.servers.findOneBy({ ownerId, idempotencyKey });
  if (existing) return existing;
}
try {
  server = await this.dataSource.transaction(/* INSERT server + event */);
} catch (error) {
  // Два параллельных запроса прошли проверку; уникальный индекс пропустил один
  if (idempotencyKey && isDuplicateKey(error)) {
    return this.servers.findOneByOrFail({ ownerId, idempotencyKey });
  }
  throw error;
}
```

```sql
UNIQUE KEY uq_servers_owner_idempotency (owner_id, idempotency_key)
```

::: warning Подводные камни

- Ключ уникален **в паре с пользователем** — иначе один клиент сможет «угадать» чужой ключ и получить чужой ресурс.
- В полном варианте сервер сохраняет ещё хеш тела запроса и отвечает 422, если тот же ключ пришёл с другим телом. И ключи живут ограниченное время (24 часа у Stripe).
- В MySQL `NULL` не участвует в уникальности, поэтому заказы без ключа индекс не ограничивает.
  :::

## Асинхронные операции

Если операция длится секунды-минуты (создать ВМ, сделать бэкап, выгрузить отчёт), держать HTTP-запрос открытым нельзя: таймауты прокси, ретраи клиента, занятые воркеры. Паттерн:

1. `POST` → быстро записать намерение в БД (`status: pending`), положить задачу в очередь → **202 Accepted** + ресурс со статусом.
2. Воркер выполняет работу и меняет статус: `pending → provisioning → running` (или `failed`).
3. Клиент узнаёт о прогрессе: polling `GET /servers/{id}`, SSE/WebSocket или webhook.

```mermaid
sequenceDiagram
    participant P as Панель
    participant A as api
    participant Q as RabbitMQ
    participant W as worker
    P->>A: POST /api/v1/servers
    A->>A: INSERT status=pending (транзакция)
    A->>Q: server.provision
    A-->>P: 202 {status: pending}
    Q->>W: команда
    W->>W: pending → provisioning → running
    W->>Q: server.status (fanout)
    Q->>A: событие
    A-->>P: SSE data: {toStatus: running}
```

Альтернатива для «задач» без доменного ресурса — отдельный ресурс операции: `202` + `Location: /operations/abc`, где лежит `{ status, progress, result }`.

## OpenAPI / Swagger

**OpenAPI** — спецификация описания REST API в YAML/JSON (пути, параметры, схемы, ответы, безопасность). **Swagger UI** — интерактивная страница поверх спецификации. Из спецификации генерируют клиентов, моки и контрактные тесты.

| Подход         | Как                                                                       | Плюсы                                                     | Минусы                                                      |
| -------------- | ------------------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------- |
| Code-first     | пишешь контроллеры и DTO, спецификация генерируется (`@nestjs/swagger`)   | одна точка правды — код; быстро стартовать                | дизайн API рождается из реализации; легко забыть декораторы |
| Contract-first | сначала пишешь `openapi.yaml`, ревьюишь, из него генерируешь код/клиентов | API обсуждается до кода, фронт и бэк работают параллельно | спецификация и код могут разъехаться без генерации/проверок |

В Nest code-first выглядит так:

```ts
@Post()
@HttpCode(HttpStatus.ACCEPTED)
@ApiHeader({ name: 'Idempotency-Key', required: false })
@ApiAcceptedResponse({ type: ServerDto })
create(@Body() body: CreateServerDto) { /* ... */ }
```

А CLI-плагин `@nestjs/swagger` в `nest-cli.json` читает типы свойств и JSDoc-комментарии DTO и сам дописывает `@ApiProperty` — руками нужно только то, что из типов не вывести (enum, nullable).

## REST vs GraphQL vs gRPC

| Что                 | REST                          | GraphQL                                                             | gRPC                                                |
| ------------------- | ----------------------------- | ------------------------------------------------------------------- | --------------------------------------------------- |
| Модель              | ресурсы + методы HTTP         | один эндпоинт, клиент описывает нужные поля                         | вызов удалённых процедур по `.proto`-контракту      |
| Формат              | JSON (обычно)                 | JSON                                                                | Protobuf (бинарный)                                 |
| Транспорт           | HTTP/1.1, HTTP/2              | HTTP (POST), подписки через WS                                      | HTTP/2                                              |
| Over/under-fetching | бывает                        | решён: просишь ровно то, что нужно                                  | контракт фиксирован                                 |
| Кэширование HTTP    | из коробки (GET + ETag)       | сложно (всё через POST)                                             | нет                                                 |
| Стриминг            | SSE, WS отдельно              | subscriptions                                                       | встроенный: server/client/bidi streaming            |
| Браузер             | нативно                       | нативно                                                             | нужен gRPC-Web + прокси                             |
| Подводные камни     | версии, N запросов на экран   | N+1 в резолверах (DataLoader), сложность защиты от тяжёлых запросов | плохо дебажить, нужна кодогенерация                 |
| Когда               | публичные API, CRUD, простота | много разных клиентов с разными экранами, BFF                       | внутренние сервис-сервис вызовы, низкая латентность |

## Rate limiting

Ограничение числа запросов на клиента/ключ/IP за окно времени. Защищает от брутфорса, скрейпинга и шумных соседей. Алгоритмы: fixed window, sliding window, token bucket (разрешает короткие всплески), leaky bucket.

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 30
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 30
```

В Nest — `@nestjs/throttler` (`ThrottlerGuard`), но при нескольких инстансах счётчик надо хранить в Redis, а не в памяти процесса. Часто лимит ставят ещё раньше — в nginx (`limit_req`) или API gateway.

## Обратная совместимость и deprecation

Не ломает клиентов:

- новый эндпоинт, новое **необязательное** поле в запросе, новое поле в ответе;
- новое значение enum — **осторожно**: клиент со `switch` без `default` может упасть. Договаривайся, что клиенты терпимы к неизвестным значениям (tolerant reader).

Ломает:

- удаление/переименование поля, смена типа, новое обязательное поле, ужесточение валидации, смена кода ответа или смысла.

Как выводить из эксплуатации: пометить `deprecated: true` в OpenAPI, отдавать заголовки `Deprecation` и `Sunset: Sat, 01 Mar 2027 00:00:00 GMT`, следить по логам, кто ещё ходит, предупредить клиентов, и только потом выключить.

## Документирование

- Swagger UI / Redoc из OpenAPI — всегда актуальная справка.
- Примеры запросов/ответов и ошибок в спецификации (`@example` в JSDoc DTO подхватит CLI-плагин).
- Changelog API и гайд по миграции между версиями.
- ADR — почему API устроен именно так (как `docs/adr/0005` в MiniCloud).
- Общие типы/SDK для клиентов (в MiniCloud — `@minicloud/contracts` и `@minicloud/api-client`).

## В MiniCloud

- [configure-app.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/configure-app.ts) — `setGlobalPrefix('api')` + `enableVersioning({ type: VersioningType.URI, defaultVersion: '1' })` дают `/api/v1/...`; там же глобальный `ValidationPipe`, `AllExceptionsFilter` и Swagger на `/api/docs`.
- [ADR-0005](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0005-api-versioning-and-pagination.md) — почему версия в URI, правила добавляющих/ломающих изменений и почему page/limit, а не курсор (списки короткие, UI показывает номера страниц; для `server_events` на миллионы строк взяли бы курсор `createdAt,id`).
- [pagination.dto.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/pagination.dto.ts) — `PageQueryDto` с `@Max(100)` на `limit`; ответ — конверт `Page<T>` `{ items, page, limit, total }`.
- [all-exceptions.filter.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/all-exceptions.filter.ts) и [contracts/api.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/api.ts) — единый формат ошибок `ApiError`.
- [servers.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) — идемпотентный заказ: поиск по `(ownerId, idempotencyKey)`, транзакция, обработка `ER_DUP_ENTRY` при гонке; уникальный индекс `uq_servers_owner_idempotency` — в [миграции](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/migrations/1733650000000-InitSchema.ts).
- [servers.controller.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.controller.ts) — 202 на заказ и действия `start/stop/delete`, проверка длины `Idempotency-Key` (1–128), `ParseUUIDPipe` на `:id`, SSE-стрим статусов.
- [support.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/support/support.service.ts) — фильтрация `?q=&status=` через QueryBuilder с параметрами.

Чего нет: rate limiting, problem+json, ETag/`If-Match` для оптимистичной блокировки через HTTP, курсорная пагинация, deprecation-заголовки. Как рассказать: «формат ошибок у нас свой, но по смыслу как RFC 9457; если бы API стал публичным, перешёл бы на problem+json и добавил throttler с Redis».

## Задача-упражнение: API снапшотов сервера

Спроектируй API для снапшотов (snapshot) — копия диска сервера в момент времени, из которой можно восстановить сервер или создать новый. Подумай сам, потом открой разбор.

::: details Разбор
**Ресурсы.** Снапшот принадлежит серверу, но живёт дольше него (сервер удалили — снапшот остаётся). Поэтому создание — вложенным путём, а работа со снапшотом — плоским:

```text
POST   /api/v1/servers/{serverId}/snapshots      создать        → 202 + {status: creating}
GET    /api/v1/servers/{serverId}/snapshots      снапшоты сервера (пагинация)
GET    /api/v1/snapshots?status=ready&cursor=..  все мои снапшоты
GET    /api/v1/snapshots/{id}                    один           → 200 / 404
PATCH  /api/v1/snapshots/{id}                    переименовать  → 200
DELETE /api/v1/snapshots/{id}                    удалить        → 202 + {status: deleting}
POST   /api/v1/snapshots/{id}/restore            откатить сервер → 202 (сервер → restoring)
POST   /api/v1/servers  {"name","planId","snapshotId"}   новый сервер из снапшота
```

**Модель.** `{ id, serverId, ownerId, name, status: creating|ready|failed|deleting|deleted, sizeGb, createdAt }`, машина состояний как у серверов.

**Коды и ошибки.** 202 на все долгие действия. 409, если сервер в состоянии, где снапшот нельзя (например `deleting`) или восстановление в снапшот со статусом `creating`. 404 на чужой снапшот. 422/400 на невалидное имя. 429 или 409 при превышении квоты (например, 10 снапшотов на сервер) — квоту стоит показать в ответе.

**Идемпотентность.** `Idempotency-Key` на `POST .../snapshots` и `restore`, уникальный индекс `(owner_id, idempotency_key)`.

**Асинхронность.** api пишет `creating` и шлёт команду `snapshot.create` в RabbitMQ; worker делает работу и публикует `snapshot.status`; панель получает события через существующий SSE-стрим (новый тип события).

**Пагинация.** Снапшотов может быть много и они только добавляются — курсор по `(createdAt, id)`.

**Права.** Клиент — только свои, поддержка — все; проверка владельца в сервисе, чужое → 404.

**Совместимость.** Всё добавляющее — остаётся в v1. Новый статус сервера `restoring` — потенциально ломающий для клиентов со строгим enum: предупредить, обновить `@minicloud/contracts`.
:::

## Вопросы на собеседовании

::: details Что такое REST? Какие у него ограничения?
Архитектурный стиль: клиент-сервер, stateless, кэшируемость, единообразный интерфейс (ресурсы, методы, представления, гипермедиа), слоистая система. На практике — ресурсы-существительные, HTTP-методы как глаголы, коды ответов как результат.
:::

::: details Как назвать эндпоинт для запуска сервера?
`POST /servers/{id}/start`. Можно и `PATCH /servers/{id}` с `{status: "running"}`, но действие с побочными эффектами и своей логикой честнее выразить подресурсом. Главное — единообразие по всему API.
:::

::: details Какие коды вернёшь на создание ресурса?
201 + тело + `Location`, если создан синхронно. 202, если работа асинхронная. 400/422 на невалидные данные, 409 на конфликт (дубликат), 401/403 на права.
:::

::: details Как оформить ошибки?
Одна форма на всё API: машиночитаемый код/тип, человекочитаемое сообщение, детали по полям, путь. Стандарт — RFC 9457 problem+json. В Nest это глобальный exception filter, чтобы ни один путь не вернул другую форму.
:::

::: details Offset или cursor пагинация?
Offset — простой, даёт номера страниц и total, но дорогие глубокие страницы и съезжающие элементы при вставках. Cursor/keyset — стабильный и с постоянной ценой, но без перехода на страницу N. Админки — offset, ленты и большие таблицы — cursor.
:::

::: details Как версионировать API?
Чаще всего — в URI (`/v1/`), потому что видно и просто. Альтернативы — заголовок или media type. Новую мажорную версию заводят только для ломающих изменений, добавляющие идут в текущую. Старую поддерживают, пока клиенты не переедут, и выводят через Deprecation/Sunset.
:::

::: details Что такое идемпотентность и как сделать POST идемпотентным?
Повтор даёт тот же эффект. Для POST — заголовок `Idempotency-Key`: сервер сохраняет ключ вместе с результатом, повтор возвращает тот же результат. Гонку параллельных запросов закрывает уникальный индекс в БД, а не проверка в коде.
:::

::: details Как спроектировать долгую операцию?
202 Accepted + ресурс со статусом (или ресурс операции), работа в очереди у воркера, прогресс через polling, SSE или webhook. Обязательно идемпотентность и машина состояний, чтобы повторы и параллельные действия не ломали ресурс.
:::

::: details Code-first или contract-first?
Contract-first — когда несколько команд/клиентов и API надо согласовать до кода; спецификация генерирует клиентов и серверные заглушки. Code-first — быстрее для одной команды, спецификация всегда соответствует коду. В Nest code-first с `@nestjs/swagger` и CLI-плагином.
:::

::: details GraphQL, REST или gRPC?
REST — универсальный выбор для публичного API и CRUD, хорошо кэшируется. GraphQL — когда много клиентов с разными нуждами и хочется избавиться от over-fetching, но платишь сложностью, N+1 и кэшированием. gRPC — для внутренних сервисов: быстрый бинарный протокол, строгий контракт, стриминг.
:::

::: details Как сделать rate limiting в распределённой системе?
Счётчики в общем хранилище (Redis, `INCR` + `EXPIRE` или token bucket скриптом на Lua), ключ — пользователь/API-ключ/IP. Ответ 429 + `Retry-After`. Часть лимитов — на уровне nginx или API gateway, до приложения.
:::

::: details Какие изменения API ломающие?
Удаление/переименование поля, смена типа, новое обязательное поле запроса, ужесточение валидации, смена смысла или кода ответа. Добавление нового enum-значения — условно ломающее. Новые эндпоинты и необязательные поля — нет.
:::

::: details Как защитить сортировку и фильтры от злоупотреблений?
Белый список полей, маппинг имени в колонку без подстановки строки в SQL, индексы под разрешённые комбинации, лимит на `limit`, таймаут запросов.
:::

::: details Зачем вложенные ресурсы и когда их не надо?
Для явного «принадлежит»: `/servers/{id}/events`. Не глубже 1–2 уровней; если у сущности есть свой глобальный id и жизнь отдельно от родителя — даём ей плоский путь и фильтр `?serverId=`.
:::

## Шпаргалка

- Ресурсы — существительные во множественном числе; действие — `POST /res/{id}/action`.
- Ричардсон: 0 — RPC, 1 — ресурсы, 2 — методы+коды (норма), 3 — HATEOAS.
- 201 + `Location` / 202 + статус / 204 без тела; 409 — нельзя в текущем состоянии.
- Ошибки — одна форма; стандарт RFC 9457 `application/problem+json`; никаких стектрейсов наружу.
- Валидация на сервере всегда; лишние поля — отклонять.
- Offset: номера страниц, дорого вглубь. Keyset: `(createdAt, id)`, стабильно, только вперёд.
- `limit` с верхней границей; сортировки — только из белого списка.
- Версия в URI; ломающее → v2, добавляющее → в v1; Deprecation + Sunset.
- `Idempotency-Key` + уникальный индекс `(owner_id, key)`.
- Долгая операция: 202 → очередь → воркер → статус → SSE/polling.
- REST — публичное, GraphQL — разные клиенты/BFF, gRPC — сервис-сервис.
- 429 + `Retry-After`; счётчики в Redis при нескольких инстансах.

## Почитать

- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457)
- [OpenAPI Specification](https://spec.openapis.org/oas/latest.html)
- [NestJS: OpenAPI](https://docs.nestjs.com/openapi/introduction)
- [use-the-index-luke.com: пагинация без OFFSET](https://use-the-index-luke.com/no-offset)
- [roadmap.sh: API Design](https://roadmap.sh/api-design)
- [System Design Primer](https://github.com/donnemartin/system-design-primer)
