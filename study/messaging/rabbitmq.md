# RabbitMQ

Модель AMQP 0-9-1, типы exchange, свойства очередей, ack/nack, prefetch и полный разбор топологии MiniCloud на amqplib. RabbitMQ прямо указан в вакансии: ждут, что ты нарисуешь путь сообщения от producer до consumer и объяснишь, где оно может потеряться.

## Модель AMQP 0-9-1

Продюсер **никогда не пишет в очередь напрямую**. Он публикует в точку обмена (exchange) с ключом маршрутизации (routing key). Exchange по правилам привязок (bindings) раскладывает копии сообщения по очередям (queues). Потребитель (consumer) читает из очереди.

Аналогия: exchange — сортировочный центр почты, binding — правило «письма с индексом 101xxx — в ящик Москвы», очередь — почтовый ящик, consumer — тот, кто ящик разбирает.

```mermaid
flowchart LR
  P[Producer] -- "publish(exchange, routingKey, body)" --> X(("exchange"))
  X -- "binding: bindingKey" --> Q1[(queue A)]
  X -- "binding: bindingKey" --> Q2[(queue B)]
  Q1 --> C1[Consumer 1]
  Q1 --> C2[Consumer 2]
  Q2 --> C3[Consumer 3]
```

Термины:

- **Exchange** — маршрутизатор без хранения. Если подходящей привязки нет, сообщение отбрасывается (или возвращается продюсеру с флагом `mandatory`).
- **Queue** — буфер, который хранит сообщения до подтверждения.
- **Binding** — правило «exchange X → queue Y при ключе K».
- **Routing key** — строка, которую ставит продюсер при публикации.
- **Binding key** — строка-шаблон в привязке, с которой сравнивается routing key.
- **Virtual host (vhost)** — изолированное пространство имён (свои exchanges, очереди, права) внутри одного брокера.

## Connection vs channel

- **Connection** — одно TCP-соединение (с TLS, аутентификацией, heartbeat). Дорогое: открывать на каждое сообщение — антипаттерн.
- **Channel** — лёгкое логическое соединение внутри connection (мультиплексирование). Все операции (publish, consume, ack) идут через канал.

Правило: **одно connection на процесс, несколько каналов** (например, отдельный канал на публикацию и на потребление). Канал не потокобезопасен в многопоточных клиентах; в Node это не проблема, но ошибка канала (например, `PRECONDITION_FAILED`) **закрывает канал**, и все операции на нём падают.

```ts
import * as amqp from 'amqplib';

const connection = await amqp.connect('amqp://user:pass@rabbitmq:5672');
const channel = await connection.createChannel();
// для publisher confirms:
const confirmChannel = await connection.createConfirmChannel();
```

::: warning Подводный камень
amqplib **не переподключается сам**. Если брокер рестартанул, connection закрывается с событием `close`/`error`, и приложение должно пересоздать соединение, каналы, топологию и подписки. Для продакшена используют обёртки вроде `amqp-connection-manager` или пишут свой reconnect.

В MiniCloud reconnect свой, одинаковый в api и worker: на `close` соединения канал обнуляется и `scheduleReconnect` пробует снова с паузой 2 с → ×2 → максимум 30 с. Ошибка канала закрывает всё соединение, чтобы путь восстановления был один. Подписки воркер восстанавливает через `RabbitService.onChannel()`. Подробно — в разделе «Переподключение» ниже.
:::

## Типы exchange

### Default exchange

Безымянный direct exchange `''`, к которому каждая очередь автоматически привязана по своему имени. `publish('', 'my-queue', body)` — это «положить прямо в очередь `my-queue`». Удобно в туториалах, в проде лучше явные exchanges.

```ts
channel.sendToQueue('tasks', Buffer.from('hello')); // = publish('', 'tasks', ...)
```

### Direct

Доставляет в очереди, у которых binding key **точно равен** routing key. Для команд и маршрутизации по типу.

```ts
await ch.assertExchange('orders', 'direct', { durable: true });
await ch.bindQueue('billing', 'orders', 'order.paid');
await ch.bindQueue('shipping', 'orders', 'order.paid');
await ch.bindQueue('shipping', 'orders', 'order.cancelled');

ch.publish('orders', 'order.paid', body); // -> billing и shipping
ch.publish('orders', 'order.cancelled', body); // -> только shipping
```

### Fanout

Игнорирует routing key, копирует сообщение **во все** привязанные очереди. Чистый pub/sub: оповестить всех.

```ts
await ch.assertExchange('notifications', 'fanout', { durable: true });
await ch.bindQueue('email', 'notifications', '');
await ch.bindQueue('push', 'notifications', '');
ch.publish('notifications', '', body); // -> email и push
```

### Topic

Routing key — слова через точку (`server.eu.created`). Binding key — шаблон:

- `*` — ровно одно слово;
- `#` — ноль или больше слов.

| Binding key        | `server.eu.created` | `server.us.deleted` | `server.created` | `billing.eu.created` |
| ------------------ | ------------------- | ------------------- | ---------------- | -------------------- |
| `server.*.created` | да                  | нет                 | нет              | нет                  |
| `server.#`         | да                  | да                  | да               | нет                  |
| `*.eu.*`           | да                  | нет                 | нет              | да                   |
| `#.created`        | да                  | нет                 | да               | да                   |
| `#`                | да                  | да                  | да               | да                   |

```ts
await ch.assertExchange('events', 'topic', { durable: true });
await ch.bindQueue('audit', 'events', '#'); // всё подряд
await ch.bindQueue('eu-ops', 'events', '*.eu.*'); // всё по EU
await ch.bindQueue('server-metrics', 'events', 'server.#');
```

Topic с `#` ведёт себя как fanout, без `*` и `#` — как direct.

### Headers

Маршрутизирует по заголовкам сообщения, а не по routing key. В binding указываются аргументы и `x-match: all` (все совпали) или `any` (хотя бы один). Используется редко: медленнее и менее очевиден.

```ts
await ch.assertExchange('reports', 'headers', { durable: true });
await ch.bindQueue('pdf-eu', 'reports', '', { 'x-match': 'all', format: 'pdf', region: 'eu' });
ch.publish('reports', '', body, { headers: { format: 'pdf', region: 'eu' } });
```

| Тип     | Сравнение                 | Типичный кейс                                   |
| ------- | ------------------------- | ----------------------------------------------- |
| default | routing key = имя очереди | Туториалы, простые очереди задач                |
| direct  | точное равенство          | Команды по типу                                 |
| fanout  | без ключа, всем           | Оповестить всех подписчиков                     |
| topic   | шаблон с `*` и `#`        | События с иерархией: регион, сущность, действие |
| headers | заголовки, `x-match`      | Маршрутизация по нескольким атрибутам           |

## Свойства очередей

```ts
await ch.assertQueue('tasks', {
  durable: true, // переживает рестарт брокера
  exclusive: false, // доступна только этому connection и удаляется вместе с ним
  autoDelete: false, // удалится, когда отпишется последний consumer
  arguments: {
    'x-message-ttl': 60_000, // время жизни сообщения в очереди, мс
    'x-dead-letter-exchange': 'dlx', // куда уходят "мёртвые" сообщения
    'x-dead-letter-routing-key': 'tasks.dead', // ключ для DLX (иначе исходный)
    'x-max-length': 10_000, // максимум сообщений
    'x-overflow': 'reject-publish', // что делать при переполнении (по умолчанию drop-head)
    'x-queue-type': 'quorum', // classic | quorum | stream
  },
});
```

amqplib даёт короткие алиасы: `messageTtl`, `deadLetterExchange`, `deadLetterRoutingKey`, `maxLength`.

| Свойство                 | Смысл                                                     | Подводный камень                                                    |
| ------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------- |
| `durable`                | Метаданные очереди сохраняются на диск                    | Само по себе не сохраняет сообщения, нужны ещё persistent-сообщения |
| `exclusive`              | Принадлежит одному connection, удаляется при его закрытии | Нельзя читать из другого соединения                                 |
| `autoDelete`             | Удаляется после ухода последнего потребителя              | Если потребителя ещё не было, очередь живёт                         |
| `x-message-ttl`          | Сообщение истекает и dead-letter'ится (или выбрасывается) | Истекает только у головы очереди (classic)                          |
| `x-dead-letter-exchange` | Куда отправить отвергнутые/истёкшие/вытесненные сообщения | Без DLX они просто пропадают                                        |
| `x-max-length`           | Ограничение размера                                       | По умолчанию выбрасываются старые (`drop-head`)                     |

Сообщение становится «мёртвым» (dead-lettered), когда: его отвергли `nack`/`reject` с `requeue=false`; истёк TTL; оно вытеснено по `x-max-length`; превышен `x-delivery-limit` (quorum).

::: warning Аргументы очереди неизменяемы
Повторный `assertQueue` с другими аргументами падает с `PRECONDITION_FAILED` и **закрывает канал**. Чтобы поменять TTL или DLX, очередь надо удалить и создать заново (или использовать политики — `rabbitmqctl set_policy`, их можно менять на лету).
:::

### Classic vs quorum queues

|                         | Classic                                | Quorum                                      |
| ----------------------- | -------------------------------------- | ------------------------------------------- |
| Репликация              | Нет (зеркалирование удалено в 4.0)     | Raft, реплики на нескольких узлах           |
| Надёжность              | Потеря узла = потеря очереди           | Переживает потерю меньшинства узлов         |
| Durable                 | Опционально                            | Всегда durable                              |
| Poison message          | Руками                                 | `x-delivery-limit` — после N доставок в DLX |
| Exclusive / non-durable | Можно                                  | Нельзя                                      |
| Когда                   | Временные очереди, одиночный узел, dev | Продакшен-кластер, важные данные            |

Ещё есть **streams** (`x-queue-type: stream`) — append-only лог внутри RabbitMQ с replay по offset, ответ RabbitMQ на Kafka-сценарии.

## Persistent-сообщения

```ts
channel.publish('commands', 'server.provision', body, {
  persistent: true, // deliveryMode: 2 — писать на диск
  messageId: randomUUID(),
  contentType: 'application/json',
  headers: { 'x-attempt': 1 },
});
```

Чтобы сообщение пережило рестарт брокера, нужны **оба**: durable-очередь и `persistent: true` (deliveryMode 2). Durable exchange нужен, чтобы не пропали сами привязки.

## Publisher confirms

`publish()` в amqplib — fire-and-forget: возвращает `boolean` (есть ли место в буфере), а не «брокер принял». Если соединение упадёт сразу после вызова, сообщение может потеряться.

Publisher confirms: канал переводится в confirm mode, и брокер шлёт `ack` (принято и, для persistent в durable-очереди, записано на диск) или `nack` на каждое сообщение.

```ts
const ch = await connection.createConfirmChannel();

ch.publish('commands', 'server.provision', body, { persistent: true }, (err) => {
  if (err) logger.error('Broker nacked the message');
});
await ch.waitForConfirms(); // или промисифицировать колбэк
```

В MiniCloud так публикуются команды из api: `publishCommand` промисифицирует колбэк, и `ServersService` ждёт его — не подтвердил брокер, клиент получает ошибку, а не 202. События статуса идут без ожидания: их потеря безвредна.

Ещё два связанных механизма: `mandatory: true` + событие `return` — брокер вернёт сообщение, если его некуда маршрутизировать; и обратное давление — когда `publish()` вернул `false`, жди события `drain`.

## Consumer ack, nack, reject

```ts
await ch.consume(
  'tasks',
  async (msg) => {
    if (!msg) return; // consumer отменён брокером
    try {
      await handle(JSON.parse(msg.content.toString()));
      ch.ack(msg); // готово, удалить
    } catch {
      ch.nack(msg, false, false); // (msg, allUpTo, requeue) -> в DLX
    }
  },
  { noAck: false },
);
```

| Метод                         | Что делает                                                                                                     |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `ack(msg)`                    | Подтвердить, сообщение удаляется                                                                               |
| `nack(msg, allUpTo, requeue)` | Отвергнуть; `requeue=true` — вернуть в очередь, `false` — в DLX или удалить; расширение RabbitMQ, умеет пачкой |
| `reject(msg, requeue)`        | То же, что nack, но для одного сообщения (стандарт AMQP)                                                       |
| `noAck: true`                 | Автоподтверждение при доставке: at-most-once                                                                   |

Если канал закрылся, а сообщение не подтверждено, оно возвращается в очередь с флагом `msg.fields.redelivered = true`.

::: danger Бесконечный requeue
`nack(msg, false, true)` на сообщение, которое падает всегда (кривой JSON, баг), — горячий цикл: сообщение тут же возвращается в голову очереди, consumer снова падает, CPU 100%, логи забиты, остальные сообщения ждут. Нет ни задержки, ни счётчика. Правильно: retry через отдельную очередь с TTL и счётчиком попыток, после N попыток — DLQ. В quorum-очередях есть страховка `x-delivery-limit`.
:::

::: warning Забытый ack
Если не сделать ни ack, ни nack, сообщение висит в статусе unacked, пока жив канал. При prefetch=5 пять таких «зависших» — и consumer перестаёт получать новые. В management UI это видно по растущему `Unacked`.
:::

## Prefetch (basic.qos)

`prefetch(N)` — сколько неподтверждённых сообщений брокер может держать «в руках» у потребителя на канале. Без него брокер вытолкнет в первого подключившегося воркера всю очередь.

```ts
await ch.prefetch(5); // не больше 5 unacked одновременно
```

- **prefetch = 1** — максимально справедливое распределение (fair dispatch): следующее сообщение получает тот, кто освободился. Но простой между сообщениями из-за round-trip.
- **Большой prefetch** — выше throughput, хуже баланс, больше потеря при падении (вернётся N сообщений), выше расход памяти.
- Ориентир: для долгих задач 1–10, для коротких — десятки-сотни. Подбирается замером.

## Competing consumers

Несколько потребителей на одной очереди — брокер раздаёт сообщения по кругу (round-robin) с учётом prefetch. Это и есть горизонтальное масштабирование воркеров: запустил ещё 3 контейнера — очередь разгребается в 4 раза быстрее (если узкое место не дальше).

```bash
docker compose up -d --scale worker=4
```

Порядок обработки между потребителями не гарантирован. Если нужен один активный потребитель с горячим резервом — аргумент очереди `x-single-active-consumer: true`.

## RPC через replyTo и correlationId

Запрос-ответ поверх очередей: клиент создаёт эксклюзивную очередь для ответов, публикует запрос с `replyTo` (имя очереди) и `correlationId` (id запроса), сервер отвечает в `replyTo` с тем же `correlationId`.

```ts
const { queue: replyQueue } = await ch.assertQueue('', { exclusive: true });
const correlationId = randomUUID();
ch.publish('', 'rpc.price', Buffer.from(JSON.stringify({ planId: 'basic' })), {
  replyTo: replyQueue,
  correlationId,
});
await ch.consume(
  replyQueue,
  (msg) => {
    if (msg?.properties.correlationId === correlationId)
      resolve(JSON.parse(msg.content.toString()));
  },
  { noAck: true },
);
```

Используй осознанно: это синхронная связанность через асинхронный транспорт. Нужен таймаут на ответ. Есть оптимизация direct reply-to (`amq.rabbitmq.reply-to`) без создания очереди.

## Management UI

Плагин management (образ `rabbitmq:*-management`) даёт веб-интерфейс на порту 15672 и HTTP API:

- **Overview** — сообщения в секунду, узлы, соединения.
- **Exchanges** — список, привязки, ручная публикация (Publish message).
- **Queues** — `Ready` (ждут доставки), `Unacked` (выданы, не подтверждены), `Total`, скорость incoming/deliver/ack, потребители. Get messages — посмотреть сообщения (по умолчанию с requeue), Purge — очистить, Move — переложить (плагин shovel).
- **Connections / Channels** — кто подключён, prefetch, unacked на канале.

CLI: `rabbitmqctl list_queues name messages_ready messages_unacknowledged consumers`, `rabbitmq-diagnostics ping`.

## Топология MiniCloud

Полная картина: два направления (команды api → worker, события worker/api → все api) и цикл повторов.

```mermaid
flowchart LR
  API["api (ServersService)"] -- "server.provision / start / stop / delete" --> CMD(("minicloud.commands<br/>direct"))
  CMD -- "4 bindings по ключам" --> Q[("worker.server-commands<br/>DLX = minicloud.dlx")]
  Q --> W["worker (ServerCommandConsumer)<br/>prefetch 5"]
  W -- "сбой, attempt меньше 3:<br/>publish копии с x-attempt+1, затем ack" --> RX(("minicloud.retry<br/>fanout"))
  RX --> RQ[("worker.server-commands.retry<br/>TTL 5s, DLX = minicloud.commands<br/>без consumers")]
  RQ -- "TTL истёк: dead-letter<br/>с исходным routing key" --> CMD
  W -- "attempt = 3 или битый JSON:<br/>nack requeue=false" --> DLX(("minicloud.dlx<br/>fanout"))
  DLX --> DLQ[("worker.server-commands.dlq")]
  W -- "server.status" --> EV(("minicloud.events<br/>fanout"))
  API -- "server.status (свои переходы)" --> EV
  EV --> E1[("amq.gen-... exclusive<br/>api #1")]
  EV --> E2[("amq.gen-... exclusive<br/>api #2")]
  E1 --> S1["statusEvents$ -> SSE"]
  E2 --> S2["statusEvents$ -> SSE"]
```

| Имя                            | Тип                                                           | Кто объявляет | Зачем                                                                   |
| ------------------------------ | ------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------- |
| `minicloud.commands`           | direct, durable                                               | api и worker  | Команды по routing key `server.provision` / `start` / `stop` / `delete` |
| `minicloud.events`             | fanout, durable                                               | api и worker  | События `server.status` всем инстансам api                              |
| `minicloud.retry`              | fanout, durable                                               | worker        | Вход в очередь задержки                                                 |
| `minicloud.dlx`                | fanout, durable                                               | worker        | Dead-letter exchange основной очереди                                   |
| `worker.server-commands`       | durable, DLX=`minicloud.dlx`                                  | api и worker  | Рабочая очередь команд                                                  |
| `worker.server-commands.retry` | durable, TTL=`RETRY_DELAY_MS` (5 с), DLX=`minicloud.commands` | worker        | Отложенный повтор, у неё нет потребителей                               |
| `worker.server-commands.dlq`   | durable                                                       | worker        | Команды, исчерпавшие попытки; читает человек                            |
| `''` (имя от брокера)          | exclusive, autoDelete                                         | каждый api    | Приватная очередь событий инстанса                                      |

### Объявление топологии (worker)

Из [apps/worker/src/rabbit/rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/rabbit/rabbit.service.ts), сокращённо:

```ts
await ch.assertExchange(EXCHANGES.commands, 'direct', { durable: true });
await ch.assertExchange(EXCHANGES.events, 'fanout', { durable: true });
await ch.assertExchange(EXCHANGES.retry, 'fanout', { durable: true });
await ch.assertExchange(EXCHANGES.deadLetter, 'fanout', { durable: true });

// параметры общие с api, из @minicloud/contracts: { durable: true, deadLetterExchange: 'minicloud.dlx' }
const { name, options } = SERVER_COMMANDS_QUEUE;
await ch.assertQueue(name, options);
for (const key of COMMAND_ROUTING_KEYS) {
  await ch.bindQueue(name, EXCHANGES.commands, key);
}

await ch.assertQueue(QUEUES.serverCommandsRetry, {
  durable: true,
  messageTtl: config.retryDelayMs,
  deadLetterExchange: EXCHANGES.commands, // routing key не задан -> сохраняется исходный
});
await ch.bindQueue(QUEUES.serverCommandsRetry, EXCHANGES.retry, '');

await ch.assertQueue(QUEUES.serverCommandsDead, { durable: true });
await ch.bindQueue(QUEUES.serverCommandsDead, EXCHANGES.deadLetter, '');

await ch.prefetch(config.prefetch); // WORKER_PREFETCH, по умолчанию 5
```

Трюк с retry: у очереди задержки **нет потребителей**. Сообщение лежит в ней `messageTtl`, истекает, и брокер dead-letter'ит его в `minicloud.commands` с исходным routing key (`server.provision`) — оно возвращается в рабочую очередь. Отложенный повтор без плагина `rabbitmq-delayed-message-exchange` и без `setTimeout` в коде.

### Потребление и ack (worker)

Из [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts):

```ts
const attempt = Number(msg.properties.headers?.[ATTEMPT_HEADER] ?? 1);
try {
  await this.handler.handle(command);
  channel.ack(msg);
} catch (error) {
  if (attempt < MAX_ATTEMPTS) {
    // сначала копия в retry, потом ack оригинала: при падении между ними будет дубль, а не потеря
    channel.publish(EXCHANGES.retry, msg.fields.routingKey, msg.content, {
      ...msg.properties,
      persistent: true,
      headers: { ...msg.properties.headers, [ATTEMPT_HEADER]: attempt + 1 },
    });
    channel.ack(msg);
  } else {
    await this.handler.giveUp(command); // provisioning -> failed
    channel.nack(msg, false, false); // -> minicloud.dlx -> dlq
  }
}
```

Битый JSON сразу уходит `nack(msg, false, false)` в DLQ: повторять бессмысленно.

### Публикация и события (api)

Из [apps/api/src/messaging/rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/messaging/rabbit.service.ts):

```ts
const channel = await connection.createConfirmChannel();
await channel.assertExchange(EXCHANGES.commands, 'direct', { durable: true });
await channel.assertExchange(EXCHANGES.events, 'fanout', { durable: true });
await channel.assertExchange(EXCHANGES.deadLetter, 'fanout', { durable: true });

// та же очередь команд, что у worker: команда до его первого старта не пропадёт
const { name, options } = SERVER_COMMANDS_QUEUE;
await channel.assertQueue(name, options);
for (const key of COMMAND_ROUTING_KEYS) await channel.bindQueue(name, EXCHANGES.commands, key);

// имя '' -> брокер сгенерирует amq.gen-...; exclusive + autoDelete -> очередь умрёт вместе с процессом
const { queue } = await channel.assertQueue('', { exclusive: true, autoDelete: true });
await channel.bindQueue(queue, EXCHANGES.events, ROUTING_KEYS.status);
await channel.consume(queue, (msg) => {
  if (!msg) return;
  this.statusEvents$.next(JSON.parse(msg.content.toString()));
}, { noAck: true }); // потеря уведомления безвредна: UI перечитает статус из MySQL

publishCommand(type, serverId, requestedBy): Promise<void> {
  const channel = this.requireChannel();
  return new Promise((resolve, reject) => {
    channel.publish(EXCHANGES.commands, ROUTING_KEYS[type], this.encode(message), {
      persistent: true,
      messageId: message.messageId,
      contentType: 'application/json',
    }, (error) => (error ? reject(new Error('RabbitMQ rejected the command')) : resolve()));
  });
}
```

Почему у каждого api своя эксклюзивная очередь: если бы все инстансы читали одну именованную очередь, сработали бы competing consumers — событие получил бы один api, а SSE-клиент, подключённый к другому, его бы не увидел. Fanout + очередь на инстанс = каждый api получает каждое событие.

Оба сервиса делают `assertExchange` на общие exchanges и `assertQueue` на очередь команд — объявление идемпотентно, поэтому порядок старта api и worker не важен. Очередь команд объявляют оба намеренно: если бы её объявлял только worker, команда, опубликованная до его первого старта, ушла бы в exchange без привязок и пропала. Параметры очереди (`SERVER_COMMANDS_QUEUE`) и routing keys (`COMMAND_ROUTING_KEYS`) лежат в `packages/contracts`: аргументы обязаны совпадать до байта, иначе второй assert получит `PRECONDITION_FAILED`.

### Переподключение

amqplib сам не переподключается, поэтому в обоих сервисах одинаковая схема:

- при старте — до 10 попыток `amqp.connect` с паузой 2 с, потом процесс падает, и его перезапускает оркестратор;
- на `close` соединения канал обнуляется, затем `scheduleReconnect` с экспоненциальной паузой 2 с → 4 с → … → максимум 30 с, пока брокер не вернётся;
- ошибка канала (например, `PRECONDITION_FAILED`) закрывает и соединение — все сбои восстанавливаются одним путём.

В api `isConnected()` означает «есть живой канал», поэтому во время обрыва `/api/health` отдаёт 503 `degraded`, а `publishCommand` — ошибку. Проверено вживую: остановил брокер — 503 и `rabbit: false`, вернул — 200 без рестарта api.

В worker подписка `consume` живёт на канале и умирает вместе с ним. Поэтому consumer регистрируется через `RabbitService.onChannel(listener)`: listener вызывается с текущим каналом и заново с каждым новым. ack/nack идут в тот канал, который доставил сообщение (`onMessage(msg, channel)`): delivery tag имеет смысл только внутри него. Ошибку обработки consumer ловит (`.catch` с warn) — если канал умер посреди обработки, неподтверждённое сообщение брокер доставит снова, а unhandled rejection не уронит процесс.

### Почему amqplib, а не @nestjs/microservices

[ADR-0002](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0002-rabbitmq-topology-with-amqplib.md): транспорт RMQ из `@nestjs/microservices` объявляет одну очередь на микросервис, прячет exchanges, а retry и DLQ на нём делаются обходными путями. amqplib — больше кода, но видны каждый exchange, аргумент очереди, ack и nack. Для учебного проекта видимость механики важнее краткости. В реальном проекте ещё смотрят на `@golevelup/nestjs-rabbitmq` — декораторы поверх amqplib с явной топологией.

## Кластеры и quorum queues

- Кластер RabbitMQ — несколько узлов с общими метаданными (пользователи, exchanges, bindings). Сообщения classic-очереди живут на одном узле.
- Для отказоустойчивости — **quorum queues** (Raft): лидер + реплики, запись подтверждается большинством. Кластер из 3 узлов переживает потерю одного, из 5 — двух. Нечётное число узлов.
- Зеркалирование classic-очередей (classic mirrored queues) удалено в RabbitMQ 4.0 — только quorum или streams.
- Клиент должен уметь переподключаться к другому узлу (список адресов или балансировщик перед кластером).
- Federation и Shovel — для связи брокеров между дата-центрами.

## В MiniCloud

- [packages/contracts/src/messaging.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/messaging.ts) — все имена exchanges, очередей, routing keys, `ATTEMPT_HEADER = 'x-attempt'`, `MAX_ATTEMPTS = 3`. Один источник правды для api и worker.
- [apps/worker/src/rabbit/rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/rabbit/rabbit.service.ts) — объявление всей топологии команд, prefetch, переподключение и `onChannel`.
- [apps/worker/src/provisioning/server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts) — ack / retry + ack / nack в DLQ.
- [apps/api/src/messaging/rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/messaging/rabbit.service.ts) — confirm-канал, `publishCommand` с `persistent: true`, который ждёт подтверждения брокера, объявление очереди команд, эксклюзивная очередь событий с `noAck: true`, переподключение и `isConnected()` для health.
- [docker-compose.yml](https://github.com/ScobarDen/minicloud/blob/main/docker-compose.yml) — образ `rabbitmq:4.0-management-alpine`, UI на `:15672`, healthcheck `rabbitmq-diagnostics -q ping`, фиксированный `hostname` (иначе новый контейнер = новый узел = пустой брокер).
- Поиграться: поставь `PROVISION_FAILURE_RATE=1` и смотри в UI, как сообщение ходит по `retry` и оседает в `dlq`.

Что бы улучшил (честно, этого нет в коде): transactional outbox для дыры между коммитом и публикацией; healthcheck воркера (жив ли канал и подписка); jitter в паузе переподключения, чтобы реплики не ломились в брокер синхронно; quorum-очереди в кластере; `x-delivery-limit` как страховку.

## Вопросы на собеседовании

::: details Опиши путь сообщения в RabbitMQ.
Продюсер публикует в exchange с routing key. Exchange по типу и привязкам выбирает очереди и кладёт в каждую копию. Брокер пушит сообщения потребителям очереди с учётом prefetch. Потребитель обрабатывает и шлёт ack — сообщение удаляется; nack/reject — возвращается в очередь или уходит в DLX.
:::

::: details Какие типы exchange бывают?
Direct — точное совпадение routing key и binding key. Fanout — всем привязанным очередям, ключ игнорируется. Topic — шаблоны с `*` (одно слово) и `#` (ноль и больше слов). Headers — по заголовкам с `x-match all/any`. Плюс default exchange — direct без имени, где каждая очередь привязана по своему имени.
:::

::: details Что значит durable и persistent, и нужно ли оба?
Durable — очередь или exchange переживают рестарт брокера. Persistent (deliveryMode 2) — сообщение пишется на диск. Нужны оба: durable-очередь с transient-сообщениями после рестарта будет пустой, а persistent-сообщение в non-durable очереди пропадёт вместе с очередью.
:::

::: details Чем connection отличается от channel?
Connection — TCP-соединение, дорогое. Channel — лёгкое логическое соединение внутри него, через каналы идут все операции. Обычно одно connection на процесс и несколько каналов. Ошибка уровня канала закрывает только канал.
:::

::: details Что такое prefetch и как его выбрать?
`basic.qos` — лимит неподтверждённых сообщений на канал. Без него брокер выгрузит всю очередь в первого потребителя. Маленький prefetch даёт справедливое распределение между воркерами, большой — throughput. Для долгих задач 1–10, для быстрых больше; подбирается нагрузочным тестом.
:::

::: details Ack, nack, reject — в чём разница?
Ack — обработано, удалить. Reject — отвергнуть одно сообщение с requeue или без. Nack — расширение RabbitMQ, то же, что reject, но может отвергнуть пачку (`allUpTo`). С `requeue=false` сообщение уходит в DLX, если он настроен, иначе удаляется.
:::

::: details Почему опасен nack с requeue=true?
Сообщение мгновенно возвращается в очередь, и если ошибка постоянная — получается горячий цикл без задержки и без счётчика попыток: CPU и логи горят, остальные сообщения ждут. Делают retry через TTL-очередь со счётчиком в заголовке и DLQ после N попыток, либо `x-delivery-limit` у quorum-очередей.
:::

::: details Как сделать отложенный retry в RabbitMQ?
Без плагинов: очередь задержки с `x-message-ttl` и `x-dead-letter-exchange`, указывающим обратно на рабочий exchange; у неё нет потребителей, сообщение истекает и возвращается. Варианты: несколько очередей с разными TTL для backoff, или плагин delayed-message-exchange с заголовком `x-delay`.
:::

::: details Что такое DLX и когда сообщение туда попадает?
Dead letter exchange — exchange, указанный в аргументе очереди. Туда уходит сообщение, если его отвергли без requeue, истёк TTL, оно вытеснено по max-length или превышен delivery limit. Обычно к DLX привязана DLQ, которую мониторят и разбирают.
:::

::: details Как гарантировать, что сообщение не потеряется по пути до брокера?
Publisher confirms: канал в confirm mode, брокер подтверждает каждое сообщение после записи. Плюс `mandatory` и обработка `return`, если сообщение некуда маршрутизировать. Плюс durable + persistent. А потерю между коммитом БД и публикацией закрывает transactional outbox.
:::

::: details Classic или quorum queue?
Quorum — реплицируемая по Raft очередь, переживает потерю меньшинства узлов, всегда durable, есть delivery limit. Classic — без репликации, но может быть exclusive и временной. Для важных данных в кластере — quorum, для временных очередей вроде ответов RPC или приватных очередей событий — classic.
:::

::: details Почему в MiniCloud у каждого инстанса api своя очередь событий?
Каждому инстансу нужны все события, потому что SSE-клиент конкретного пользователя может быть подключён к любому из них. Одна общая очередь превратилась бы в competing consumers и раздала события по одному инстансу. Поэтому fanout exchange и эксклюзивная autoDelete-очередь на инстанс с именем от брокера.
:::

::: details Почему в MiniCloud сначала публикуют копию в retry, а потом ack?
Если процесс упадёт между двумя шагами, при таком порядке оригинал не подтверждён и вернётся — будет дубль, который поглотит идемпотентный обработчик. При обратном порядке ack уже ушёл, а копия не опубликована — команда потеряна. Дубль лучше потери.
:::

::: details Почему amqplib, а не @nestjs/microservices?
Транспорт Nest RMQ создаёт одну очередь на сервис и прячет exchanges, поэтому DLX, retry-очереди и ручные ack делаются через обходы. Голый amqplib даёт явный контроль над топологией. Минус — больше кода и самому писать reconnect (в MiniCloud он есть: экспоненциальная пауза до 30 с и `onChannel` для повторной подписки).
:::

::: details Что смотреть в management UI при проблемах?
Ready растёт — потребители не успевают или их нет. Unacked растёт и не падает — потребитель завис или забывает ack. Consumers = 0 — воркер упал. Растёт DLQ — массовые ошибки обработки. Плюс скорости publish/deliver/ack на графиках.
:::

## Шпаргалка

- Producer → exchange (routing key) → binding (binding key) → queue → consumer (ack).
- Одно connection на процесс, много channels. amqplib сам не переподключается — в MiniCloud свой `scheduleReconnect` (2 с ×2 до 30 с) и `onChannel` для повторного `consume`.
- direct = точно, fanout = всем, topic = `*` одно слово / `#` ноль+, headers = по заголовкам, default = по имени очереди.
- Надёжность: durable queue + persistent message + publisher confirms + manual ack.
- Аргументы очереди неизменяемы: другой assert = `PRECONDITION_FAILED` и закрытый канал.
- Dead letter: nack/reject без requeue, TTL, max-length, delivery-limit.
- `requeue=true` на вечную ошибку = горячий цикл. Retry через TTL-очередь + счётчик + DLQ.
- prefetch: мало — справедливо, много — быстро. Competing consumers = масштаб воркеров.
- Quorum queues = Raft-репликация, mirrored classic удалены в 4.0.
- MiniCloud: commands (direct) → `worker.server-commands`; retry (fanout) → `.retry` (TTL 5 с, DLX → commands); dlx (fanout) → `.dlq`; events (fanout) → эксклюзивная очередь на каждый api.

## Почитать

- [RabbitMQ Tutorials](https://www.rabbitmq.com/tutorials) — особенно Work Queues, Routing, Topics, RPC.
- [AMQP 0-9-1 Model Explained](https://www.rabbitmq.com/tutorials/amqp-concepts)
- [Consumer Acknowledgements and Publisher Confirms](https://www.rabbitmq.com/docs/confirms)
- [Dead Letter Exchanges](https://www.rabbitmq.com/docs/dlx)
- [Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues)
- [amqplib API reference](https://amqp-node.github.io/amqplib/channel_api.html)
