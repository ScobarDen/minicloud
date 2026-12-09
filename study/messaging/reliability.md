# Надёжность обработки сообщений

Идемпотентность, retry с задержкой, DLQ, dual write, transactional outbox, inbox, saga, graceful shutdown и мониторинг очередей. Это то, о чём спрашивают Middle/Senior: «а что если упадёт вот тут?» — и ждут конкретного ответа, а не «ну RabbitMQ надёжный».

## Идемпотентный consumer

Идемпотентность (idempotency) — повторное выполнение операции даёт тот же результат, что и однократное. При at-least-once доставке это обязательное свойство обработчика: дубль придёт обязательно, вопрос только когда.

Откуда дубли:

- consumer обработал, упал до ack → redelivery;
- продюсер не получил publisher confirm и переопубликовал;
- retry-логика сама шлёт копию;
- пользователь дважды нажал кнопку.

### Способ 1: проверка состояния (state-based)

Перед действием проверяем, нужно ли оно. Работает, когда у сущности есть машина состояний.

```ts
async handle(cmd: ServerCommandMessage) {
  const server = await this.servers.findOneBy({ id: cmd.serverId });
  if (!server) return; // удалили — нечего делать
  if (server.status !== 'pending' && server.status !== 'provisioning') return; // дубль

  // захват: UPDATE ... WHERE status = 'pending' — выиграет только одна доставка
  const { affected } = await this.servers.update(
    { id: server.id, status: 'pending' },
    { status: 'provisioning' },
  );
  if (!affected) return;
  // ...
}
```

Важно: проверка и изменение должны быть **атомарными** — условный `UPDATE ... WHERE status = :expected` (compare-and-set, оптимистичная блокировка). Пара «SELECT, потом UPDATE без условия» — гонка: две параллельные доставки обе увидят `pending`.

### Способ 2: таблица обработанных сообщений (inbox / processed ids)

Универсальный способ, когда нет естественного состояния: сохраняем `messageId` в той же транзакции, что и бизнес-изменение, уникальный индекс отсекает повтор.

```sql
CREATE TABLE processed_messages (
  consumer varchar(64) NOT NULL,
  message_id varchar(36) NOT NULL,
  processed_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (consumer, message_id)
) ENGINE=InnoDB;
```

```ts
await this.dataSource.transaction(async (m) => {
  try {
    await m.insert(ProcessedMessage, { consumer: 'billing', messageId: msg.messageId });
  } catch (e) {
    if (isDuplicateKey(e)) return; // уже обрабатывали — выходим, потом ack
    throw e;
  }
  await m.update(Account, { id }, { balance: () => 'balance - 100' });
});
channel.ack(raw);
```

Подводные камни: таблицу надо чистить (TTL по `processed_at`, держать дольше максимального окна повторов); если побочный эффект вне БД (HTTP к гипервизору, письмо), транзакция его не покроет — нужен ключ идемпотентности у внешнего API.

### Способ 3: естественно идемпотентные операции

`SET status = 'running'` идемпотентно, `balance = balance - 100` — нет. `PUT` с полным состоянием — да, `POST /charges` — нет (нужен `Idempotency-Key`).

## Retry с задержкой

Ошибки бывают:

- **Временные (transient)** — таймаут, недоступна БД, 503 гипервизора. Повтор поможет.
- **Постоянные (permanent)** — битый JSON, валидация, баг. Повтор не поможет никогда.

Retry только для временных, с задержкой и лимитом попыток. Мгновенный `nack(requeue=true)` не годится: горячий цикл, нет счётчика.

### Как это сделано в MiniCloud

```mermaid
sequenceDiagram
  participant Q as worker.server-commands
  participant W as worker
  participant RX as minicloud.retry
  participant RQ as ".retry (TTL 5s)"
  participant DLQ as ".dlq"
  Q->>W: provision (x-attempt нет = 1)
  W->>W: handler бросил исключение
  W->>RX: publish копии, x-attempt = 2
  W->>Q: ack оригинала
  RX->>RQ: копия ждёт 5 с
  RQ->>Q: TTL истёк, dead-letter в minicloud.commands
  Q->>W: provision (x-attempt = 2)
  W->>RX: снова сбой, x-attempt = 3
  RQ->>Q: через 5 с
  Q->>W: provision (x-attempt = 3)
  W->>W: снова сбой, attempt = MAX_ATTEMPTS
  W->>W: giveUp(): provisioning -> failed
  W->>DLQ: nack(requeue=false) через minicloud.dlx
```

Ключевые решения:

- Счётчик попыток — в заголовке `x-attempt` (`ATTEMPT_HEADER`), `MAX_ATTEMPTS = 3`.
- Задержка — очередь без потребителей с `messageTtl` и DLX обратно на `minicloud.commands`.
- Порядок «publish копии → ack оригинала»: падение между ними даёт дубль, а не потерю.
- После последней попытки — `giveUp()` переводит сервер в `failed` (пользователь видит честный статус, а не вечный `provisioning`) и `nack` в DLQ.

### Exponential backoff и jitter

Фиксированная задержка (5 с в MiniCloud) — просто. Экспоненциальная задержка (exponential backoff) — `base * 2^attempt`: 1 с, 2 с, 4 с, 8 с… Даёт упавшей зависимости время подняться и не добивает её. Джиттер (jitter) — случайная добавка, чтобы тысяча клиентов не ретраила синхронно (thundering herd).

```ts
function backoffMs(attempt: number, baseMs = 1000, capMs = 60_000): number {
  const exp = Math.min(capMs, baseMs * 2 ** (attempt - 1));
  return Math.floor(Math.random() * exp); // "full jitter"
}
```

В RabbitMQ без плагинов TTL у очереди один, поэтому backoff делают **лестницей очередей**: `.retry.1s`, `.retry.10s`, `.retry.60s` — и выбирают очередь по номеру попытки. Или задают TTL на самом сообщении (`expiration`), но в classic-очереди сообщение истекает только из головы: длинное впереди блокирует короткие. Третий путь — плагин `rabbitmq-delayed-message-exchange` с заголовком `x-delay`.

## Poison messages и DLQ

Ядовитое сообщение (poison message) — то, что гарантированно роняет обработчик: невалидный JSON, неизвестная версия схемы, данные, нарушающие инвариант. Его надо как можно быстрее убрать с пути, иначе оно блокирует очередь или жжёт ресурсы.

Очередь недоставленных сообщений (dead letter queue, DLQ) — куда складываются сообщения, которые не удалось обработать. Это **не мусорка**, а очередь на разбор.

Что делать с DLQ:

1. **Алерт** на ненулевую или растущую длину DLQ (`messages` в `worker.server-commands.dlq` больше 0 за 5 минут).
2. **Разбор**: посмотреть сообщение (management UI → Get messages), заголовок `x-death` (откуда, почему: `rejected`/`expired`/`maxlen`, сколько раз), логи по `messageId`.
3. **Исправить причину**: баг — фикс и деплой; данные — поправить; внешний сервис — дождаться.
4. **Ручной ретрай (redrive)**: переложить сообщения обратно в рабочую очередь (shovel / Move messages в UI / скрипт) или повторить на уровне бизнес-операции.
5. **Выбросить осознанно**, если сообщение больше неактуально, и записать это.

В MiniCloud выбран путь 4 на уровне домена: сервер в статусе `failed`, поддержка жмёт **Retry provisioning**, api делает `failed → pending` и публикует **новую** команду. Это чище, чем перекладывать старое сообщение: новая команда проходит все проверки заново.

## Dual write problem

Проблема двойной записи (dual write): нужно атомарно изменить БД **и** опубликовать сообщение, а общей транзакции у MySQL и RabbitMQ нет. Любой порядок оставляет дыру:

| Порядок                   | Падение между шагами                  | Итог                             |
| ------------------------- | ------------------------------------- | -------------------------------- |
| Publish, потом commit     | Сообщение ушло, транзакция откатилась | Воркер ищет сервер, которого нет |
| Commit, потом publish     | Строка есть, сообщения нет            | Сервер навсегда в `pending`      |
| Publish внутри транзакции | Commit упал после publish             | Как первый случай                |

Двухфазный коммит (2PC/XA) между БД и брокером RabbitMQ не поддерживает, да и в целом его избегают: медленно и хрупко.

MiniCloud выбрал «commit, потом publish» и **честно записал дыру** в ADR-0001. Publisher confirms (команды api публикует через confirm-канал и ждёт подтверждения) сужают её: если брокер не принял команду, клиент получает ошибку, а не ложный 202. Но если процесс умер между коммитом и публикацией, строка в `pending` всё равно останется без команды.

## Transactional outbox

Решение: сообщение пишется **в ту же БД, в той же транзакции**, что и бизнес-изменение, — в таблицу исходящих (outbox). Отдельный процесс-ретранслятор (relay) читает outbox и публикует в брокер. Атомарность обеспечивает БД: либо есть и сервер, и сообщение, либо ни того, ни другого.

```mermaid
flowchart LR
  API["api: POST /servers"] -- "BEGIN; INSERT servers;<br/>INSERT server_events;<br/>INSERT outbox; COMMIT" --> DB[("MySQL")]
  R["outbox relay<br/>(poller)"] -- "SELECT ... FOR UPDATE SKIP LOCKED" --> DB
  R -- "publish + confirm" --> MQ(("RabbitMQ"))
  R -- "UPDATE outbox SET published_at" --> DB
  MQ --> W["worker"]
```

Гарантия — at-least-once: relay может опубликовать и упасть до отметки `published_at`, тогда сообщение уйдёт повторно. Поэтому потребитель всё равно идемпотентный (у MiniCloud он уже такой).

### Два способа ретрансляции

- **Polling publisher** — relay раз в N мс выбирает неопубликованные строки. Просто, работает везде. Минусы: задержка до интервала, нагрузка на БД запросами.
- **Change Data Capture (CDC)** — читать бинлог MySQL (Debezium, Maxwell) и превращать вставки в outbox в сообщения. Почти нулевая задержка, нет поллинга. Минусы: ещё одна инфраструктура (Debezium + Kafka Connect), права на бинлог.

### Как бы внедрил в MiniCloud

1. Миграция:

```ts
export class AddOutbox1734000000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE outbox (
        id varchar(36) NOT NULL,
        exchange varchar(64) NOT NULL,
        routing_key varchar(64) NOT NULL,
        payload json NOT NULL,
        headers json NULL,
        created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        published_at datetime(3) NULL,
        attempts int NOT NULL DEFAULT 0,
        PRIMARY KEY (id),
        KEY idx_outbox_unpublished (published_at, created_at)
      ) ENGINE=InnoDB
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE outbox');
  }
}
```

2. Запись в той же транзакции, что и сервер (вместо `publishCommand` после коммита):

```ts
server = await this.dataSource.transaction(async (manager) => {
  const created = await manager.save(manager.create(ServerEntity, { /* ... */ status: 'pending' }));
  await manager.save(manager.create(ServerEventEntity, {/* ... */}));
  const messageId = randomUUID();
  await manager.insert(OutboxEntity, {
    id: messageId,
    exchange: EXCHANGES.commands,
    routingKey: ROUTING_KEYS.provision,
    payload: { messageId, type: 'provision', serverId: created.id, requestedBy, occurredAt },
  });
  return created;
});
```

3. Поллер (в api или отдельным процессом), с confirm-каналом — в api он уже есть, `publishCommand` ждёт подтверждения брокера:

```ts
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick().catch((e) => this.logger.error(e)), 500);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async tick() {
    await this.dataSource.transaction(async (m) => {
      // SKIP LOCKED: несколько инстансов api не возьмут одни и те же строки
      const rows: OutboxRow[] = await m.query(
        `SELECT * FROM outbox WHERE published_at IS NULL
         ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED`,
      );
      for (const row of rows) {
        await this.rabbit.publishConfirmed(row.exchange, row.routing_key, row.payload, {
          messageId: row.id,
          persistent: true,
        });
        await m.query('UPDATE outbox SET published_at = NOW(3) WHERE id = ?', [row.id]);
      }
    });
  }
}
```

4. Чистка: `DELETE FROM outbox WHERE published_at < NOW() - INTERVAL 7 DAY` по крону.

5. То же для событий `server.status` у воркера, если их потеря станет важна (сейчас потеря события безвредна: UI перечитает статус из MySQL).

::: warning Подводные камни outbox
Порядок: при нескольких relay или ретраях публикации порядок может нарушиться — потребитель должен это переживать. Долгая транзакция с publish внутри держит блокировки — держи пачки маленькими. `SKIP LOCKED` есть в MySQL 8.0+.
:::

## Inbox pattern

Зеркало outbox на стороне потребителя: входящее сообщение сначала записывается в таблицу `inbox` (с уникальным `message_id`), сразу ack, а обработка идёт из таблицы. Даёт дедупликацию, возможность переобработать и аудит. Упрощённая версия — та самая таблица processed ids из раздела про идемпотентность.

## Saga

Сага (saga) — способ выполнить бизнес-транзакцию, растянутую на несколько сервисов, без распределённой транзакции: цепочка локальных транзакций, у каждой есть **компенсирующее действие (compensating action)**, которое семантически отменяет её при сбое дальше по цепочке.

Пример — заказ VPS с биллингом:

| Шаг | Действие                              | Компенсация                          |
| --- | ------------------------------------- | ------------------------------------ |
| 1   | Order: создать заказ `pending`        | Отменить заказ (`cancelled`)         |
| 2   | Billing: заблокировать/списать деньги | Вернуть деньги (refund / снять блок) |
| 3   | Provisioning: создать VM              | Удалить VM                           |
| 4   | Notifications: письмо «сервер готов»  | Не нужна (или письмо «извините»)     |

Если шаг 3 упал после всех ретраев — выполняются компенсации в обратном порядке: вернуть деньги (2), отменить заказ (1).

### Хореографическая сага

```mermaid
sequenceDiagram
  participant O as Orders
  participant B as Billing
  participant P as Provisioning
  O->>B: event OrderPlaced
  B->>P: event PaymentCaptured
  P-->>B: event ProvisioningFailed
  B-->>O: event PaymentRefunded
  O->>O: order -> cancelled
```

### Оркестрируемая сага

Оркестратор хранит состояние саги в своей таблице (`saga_id`, `step`, `status`) и шлёт команды:

```ts
async onProvisioningFailed(sagaId: string) {
  const saga = await this.sagas.findOneByOrFail({ id: sagaId });
  saga.status = 'compensating';
  await this.sagas.save(saga);
  this.bus.send('billing.refund', { sagaId, orderId: saga.orderId, amount: saga.amount });
}

async onRefunded(sagaId: string) {
  await this.sagas.update(sagaId, { status: 'compensated' });
  this.bus.send('orders.cancel', { sagaId });
}
```

Подводные камни саги:

- **Нет изоляции**: промежуточные состояния видны другим (деньги списаны, сервера ещё нет). Лечится семантическими блокировками (статус `pending`), порядком шагов (сначала то, что легко отменить; необратимое — последним).
- Компенсации тоже могут падать → они должны быть идемпотентными и ретраиться.
- Компенсация — не откат: письмо не «отправишь назад», деньги возвращаются отдельной операцией.

## Graceful shutdown консьюмера

При деплое контейнер получает SIGTERM. Правильная последовательность:

1. Перестать брать новые сообщения: `channel.cancel(consumerTag)`.
2. Дождаться завершения текущих обработчиков (с таймаутом меньше `stop_grace_period` Docker, по умолчанию 10 с).
3. Закрыть канал и соединение.

Всё, что не успели подтвердить, брокер вернёт в очередь (`redelivered = true`), и его подхватит другой воркер — поэтому снова нужна идемпотентность.

```ts
async beforeApplicationShutdown() {
  await this.channel.cancel(this.consumerTag);
  await Promise.race([Promise.allSettled(this.inFlight), sleep(8000)]);
}
```

::: warning Подводный камень
Без `enableShutdownHooks()` Nest не вызывает `onModuleDestroy`/`beforeApplicationShutdown` по сигналу. А если Node запущен не PID 1 через shell-обёртку (`sh -c "node ..."`), SIGTERM может вообще не дойти до процесса.
:::

## Мониторинг очередей

| Метрика                                     | Что значит                 | Алерт                                                        |
| ------------------------------------------- | -------------------------- | ------------------------------------------------------------ |
| `messages_ready` (длина очереди)            | Ждут обработки             | Растёт N минут подряд                                        |
| Consumer lag / возраст старейшего сообщения | Насколько отстаём          | Старше SLO (например, 2 мин)                                 |
| `messages_unacked`                          | Выданы, но не подтверждены | Стабильно равно prefetch × consumers и не падает — зависание |
| `consumers`                                 | Сколько потребителей       | 0 на рабочей очереди                                         |
| Publish / deliver / ack rate                | Входящий и исходящий поток | Publish стабильно больше ack — не успеваем                   |
| Длина DLQ                                   | Сломанные сообщения        | Больше 0                                                     |
| Redeliver rate                              | Повторные доставки         | Рост — падения или таймауты                                  |
| Память / диск брокера                       | Ресурсы                    | Срабатывание memory/disk alarm блокирует продюсеров          |

Источники: management UI и HTTP API (`/api/queues`), встроенный плагин `rabbitmq_prometheus` (порт 15692) + готовые дашборды Grafana. Подробнее о метриках — [Наблюдаемость](/scale/observability).

## В MiniCloud

- [server-command.handler.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.handler.ts) — идемпотентность через состояние: `provision` работает только из `pending` (захват через `transition` → `provisioning`) или `provisioning` (это retry); `start/stop/delete` — только из ожидаемого `from` в `SIMPLE_STEPS`. `transition()` делает `UPDATE ... WHERE status = :from` и пишет `server_events` в одной транзакции.
- [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts) — retry через `minicloud.retry` с `x-attempt`, `MAX_ATTEMPTS = 3`, порядок «publish копии → ack», битый JSON сразу в DLQ, `giveUp()` → `failed`.
- [server-command.consumer.spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.spec.ts) — тест на ключевой сценарий: одно сообщение provision, доставленное дважды, создаёт сервер один раз и получает ack на обе доставки.
- [servers.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) — `retryProvisioning()` для кнопки поддержки ([RetryButton.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/components/RetryButton.tsx)): `failed → pending` + новая команда. Плюс HTTP-идемпотентность через `Idempotency-Key`.
- [ADR-0001](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0001-async-provisioning-via-queue.md) — «Известная дыра»: commit и publish — две операции, outbox не сделан ради краткости. На собесе это сильный ход: «я знаю про дыру, вот как её закрыть» (план выше).
- [apps/worker/src/main.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/main.ts) — `enableShutdownHooks()`: по SIGTERM соединение закрывается, unacked возвращаются в очередь. Чего нет: `channel.cancel` и ожидания in-flight обработчиков — текущая операция прерывается и будет повторена (идемпотентность это переживает).
- [apps/api/src/messaging/rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/messaging/rabbit.service.ts) — publisher confirms для команд: `createConfirmChannel`, `publishCommand` резолвится по подтверждению брокера, `ServersService` его ждёт. Очередь команд объявляют и api, и worker, поэтому команда до первого старта воркера не теряется. Переподключение на лету — в обоих сервисах, см. [RabbitMQ](/messaging/rabbitmq).
- Чего нет и что бы добавил: outbox, алерты на DLQ, exponential backoff в ретраях обработки (сейчас фиксированные 5 с TTL-очереди), healthcheck воркера.

## Вопросы на собеседовании

::: details Что такое идемпотентный consumer и как его сделать?
Обработчик, для которого повторная обработка того же сообщения не меняет результат. Способы: проверка состояния с условным апдейтом (compare-and-set), таблица обработанных messageId с уникальным индексом в той же транзакции, естественно идемпотентные операции, ключи идемпотентности для внешних API.
:::

::: details Почему SELECT, а потом UPDATE — плохая проверка на дубль?
Между ними гонка: две параллельные доставки обе прочитают `pending` и обе выполнят работу. Проверка и изменение должны быть одной атомарной операцией: `UPDATE ... WHERE status = 'pending'` и смотреть на `affected`, или уникальный индекс, или `SELECT ... FOR UPDATE`.
:::

::: details Как сделать retry с задержкой в RabbitMQ?
Очередь задержки без потребителей с `x-message-ttl` и DLX, указывающим на рабочий exchange. Упавшее сообщение публикуется туда со счётчиком попыток в заголовке, оригинал подтверждается. После TTL брокер возвращает его в рабочую очередь. Для backoff — несколько очередей с разными TTL или плагин delayed message.
:::

::: details Что такое poison message и как с ним бороться?
Сообщение, которое всегда роняет обработчик. Его надо распознать (ошибка парсинга/валидации сразу, либо исчерпаны попытки) и убрать в DLQ, чтобы не блокировать очередь и не жечь ресурсы. Страховка — лимит доставок (`x-delivery-limit` у quorum-очередей).
:::

::: details Что делать с сообщениями в DLQ?
Алерт на ненулевую длину, разбор по заголовку `x-death` и логам, исправление причины, затем redrive обратно в рабочую очередь или повтор на уровне бизнес-операции, либо осознанное удаление. DLQ без мониторинга — это тихая потеря данных.
:::

::: details Что такое dual write problem?
Нужно атомарно записать в БД и опубликовать в брокер, а общей транзакции нет. Commit-потом-publish теряет сообщение при падении между шагами, publish-потом-commit публикует то, чего нет в БД. Решения — transactional outbox или CDC.
:::

::: details Как работает transactional outbox?
Сообщение пишется в таблицу outbox в той же транзакции, что и бизнес-данные, поэтому они атомарны. Отдельный relay поллит неопубликованные строки (или читает бинлог через CDC), публикует с confirm и помечает опубликованными. Доставка at-least-once, потребитель должен быть идемпотентным.
:::

::: details Polling publisher или CDC?
Polling проще: обычный SQL, никаких новых систем, но задержка до интервала и нагрузка на БД. CDC (Debezium по бинлогу) даёт почти нулевую задержку без поллинга, но требует инфраструктуры и доступа к бинлогу. Начинают обычно с поллинга с `FOR UPDATE SKIP LOCKED`.
:::

::: details Что такое inbox pattern?
Входящее сообщение сначала сохраняется в таблицу inbox с уникальным id и подтверждается, затем обрабатывается из таблицы. Даёт дедупликацию, повторную обработку и аудит. Упрощённо — просто таблица обработанных messageId.
:::

::: details Что такое сага и чем она отличается от распределённой транзакции?
Сага — последовательность локальных транзакций в разных сервисах, где у каждого шага есть компенсирующее действие на случай сбоя дальше. В отличие от 2PC, нет блокировок и координатора транзакции, но нет и изоляции: промежуточные состояния видны. Бывает хореографической (через события) и оркестрируемой (через координатора).
:::

::: details Приведи пример компенсирующих действий.
Заказ VPS: создать заказ → списать деньги → создать VM. Если VM не создалась после всех попыток — вернуть деньги, отменить заказ. Компенсации идут в обратном порядке, должны быть идемпотентными и ретраиться. Необратимые шаги (письмо) ставят в конец.
:::

::: details Как корректно остановить consumer при деплое?
По SIGTERM отменить подписку (`basic.cancel`), дождаться текущих обработчиков с таймаутом меньше grace period, закрыть канал и соединение. Неподтверждённые сообщения брокер вернёт в очередь, их доделает другой воркер — значит, обработчик должен быть идемпотентным.
:::

::: details Какие метрики очередей мониторить?
Длина очереди и возраст старейшего сообщения, unacked, число потребителей, скорости publish/deliver/ack, длина DLQ, redeliver rate, память и диск брокера. Алерты: очередь растёт N минут, consumers = 0, DLQ больше 0.
:::

::: details Что будет в MiniCloud, если api упадёт между коммитом и публикацией?
Сервер останется в `pending` навсегда: строка есть, команды нет. Это известная дыра из ADR-0001; publisher confirms её не закрывают — они подтверждают только ту публикацию, до которой дело дошло. Закрывается outbox: команда пишется в таблицу в той же транзакции, relay её публикует. Быстрый костыль — периодический джоб «переопубликовать команды для серверов в pending старше N минут»; идемпотентный воркер переживёт дубль.
:::

## Шпаргалка

- At-least-once → дубли будут → обработчик идемпотентный.
- Идемпотентность: compare-and-set (`UPDATE ... WHERE status = :from`), processed ids с UNIQUE, естественно идемпотентные операции.
- Retry только для временных ошибок, с задержкой, лимитом и backoff + jitter.
- RabbitMQ retry без плагинов: TTL-очередь без consumers + DLX обратно в рабочий exchange + счётчик в заголовке.
- Сначала publish копии, потом ack: дубль лучше потери.
- Poison → сразу DLQ. DLQ = алерт + разбор + redrive.
- Dual write не решается порядком операций. Решение — outbox (polling или CDC).
- Outbox: INSERT в той же транзакции → relay → publish с confirm → `published_at`.
- Saga: локальные транзакции + компенсации; хореография или оркестрация; нет изоляции.
- Graceful shutdown: cancel → дождаться in-flight → close; unacked вернутся.
- Мониторинг: ready, unacked, consumers, age, DLQ, rates.

## Почитать

- [microservices.io: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
- [microservices.io: Saga](https://microservices.io/patterns/data/saga.html)
- [RabbitMQ: Reliability Guide](https://www.rabbitmq.com/docs/reliability)
- [RabbitMQ: Dead Letter Exchanges](https://www.rabbitmq.com/docs/dlx)
- [RabbitMQ: Monitoring](https://www.rabbitmq.com/docs/monitoring)
- Клеппман, «Designing Data-Intensive Applications», главы 9 и 11.
