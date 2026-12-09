# Наблюдаемость

Логи, метрики, трейсинг, healthchecks, алертинг и инциденты. Наблюдаемость (observability) — способность по внешним сигналам понять, что происходит внутри системы. В распределённой системе с очередями без неё баг ищется неделю, поэтому Senior-кандидата обязательно спросят «как вы узнаете, что что-то сломалось, и как найдёте где».

## Три столпа

| Столп             | Отвечает на вопрос                   | Пример                                                        | Стоимость                    |
| ----------------- | ------------------------------------ | ------------------------------------------------------------- | ---------------------------- |
| Логи (logs)       | Что именно произошло в этом запросе? | `{"level":"error","msg":"provision failed","serverId":"..."}` | Дорого хранить, много объёма |
| Метрики (metrics) | Сколько и как быстро в целом?        | `http_requests_total{status="500"} 42`                        | Дёшево, агрегаты             |
| Трейсы (traces)   | Где по цепочке сервисов ушло время?  | api 12 мс → RabbitMQ → worker 4.1 с                           | Средне, обычно семплируются  |

Метрика говорит **что** сломалось (вырос p99), трейс — **где** (в воркере, в вызове гипервизора), лог — **почему** (конкретная ошибка).

Мониторинг (monitoring) — заранее известные вопросы («жив ли сервис»). Наблюдаемость — возможность ответить на вопросы, которые заранее не придумали.

## Логи

### Структурированные логи

Строка `Server 42 failed after 3 attempts` удобна человеку, но её не отфильтруешь по `serverId`. Структурированный лог — JSON с полями, по которым можно искать и агрегировать в Loki, Elasticsearch/OpenSearch, CloudWatch.

```json
{
  "level": "warn",
  "time": "2026-12-09T10:00:00.000Z",
  "service": "worker",
  "requestId": "7f3c...",
  "messageId": "a1b2...",
  "serverId": "s-42",
  "attempt": 2,
  "msg": "provision failed",
  "err": { "type": "SimulatedFailureError", "message": "Simulated hypervisor failure" }
}
```

В Node стандарт — **pino** (быстрый, JSON по умолчанию); в Nest — `nestjs-pino`, который подменяет встроенный `Logger` и автоматически логирует HTTP-запросы с id.

```ts
// main.ts
const app = await NestFactory.create(AppModule, { bufferLogs: true });
app.useLogger(app.get(Logger)); // Logger из nestjs-pino

// app.module.ts
LoggerModule.forRoot({
  pinoHttp: {
    level: process.env.LOG_LEVEL ?? 'info',
    genReqId: (req) => (req.headers['x-request-id'] as string) ?? randomUUID(),
    redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.accessToken'],
  },
});
```

### Уровни

| Уровень | Когда                                                  |
| ------- | ------------------------------------------------------ |
| `fatal` | Процесс не может работать и завершается                |
| `error` | Операция провалилась, нужен человек (или алерт)        |
| `warn`  | Нештатно, но обработано: retry, деградация             |
| `info`  | Значимые бизнес-события: заказ создан, статус сменился |
| `debug` | Детали для отладки, в проде выключено                  |
| `trace` | Совсем подробно                                        |

Пишут в stdout — сбор логов (Docker logging driver, Fluent Bit, Promtail/Alloy, Vector) делает инфраструктура (принцип 12-factor app).

### Correlation id / request id

Один запрос пользователя проходит nginx → api → RabbitMQ → worker. Чтобы найти все его логи, нужен сквозной идентификатор (correlation id): генерируется на входе (или берётся из заголовка `X-Request-Id`), кладётся в контекст запроса, в каждый лог, в заголовки исходящих HTTP-запросов и в свойства сообщений RabbitMQ.

```ts
// Request id interceptor для Nest (без nestjs-pino)
@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { id?: string }>();
    const res = ctx.switchToHttp().getResponse<Response>();
    req.id = (req.headers['x-request-id'] as string) ?? randomUUID();
    res.setHeader('X-Request-Id', req.id);
    return requestContext.run({ requestId: req.id }, () => next.handle());
  }
}

export const requestContext = new AsyncLocalStorage<{ requestId: string }>();
```

`AsyncLocalStorage` (`node:async_hooks`) хранит контекст через всю асинхронную цепочку без передачи параметром. Дальше — передать в сообщение:

```ts
channel.publish(exchange, key, body, {
  persistent: true,
  messageId: message.messageId,
  correlationId: requestContext.getStore()?.requestId,
});
// worker: msg.properties.correlationId -> в контекст и в каждый лог
```

### Что не логировать

- **Пароли, токены** (access/refresh JWT, API-ключи), заголовки `Authorization` и `Cookie`, секреты из env.
- **PII** (personally identifiable information): email, телефон, паспорт, адрес, IP — по требованиям 152-ФЗ/GDPR либо маскировать, либо хранить с ограниченным доступом и сроком.
- Номера карт (PCI DSS), тела запросов целиком.
- Используй `redact` в pino и белые списки полей вместо «залогировать весь объект».

::: warning Подводный камень
Токен в URL (`?access_token=` для `EventSource` в MiniCloud) попадает в access-логи nginx и прокси. ADR-0007 это признаёт и ограничивает ущерб коротким TTL токена. В логах такой параметр стоит вырезать.
:::

## Метрики

Числовые временные ряды: имя + метки (labels) + значение во времени. Дёшево хранить и быстро агрегировать, на них строят дашборды и алерты.

### RED и USE

- **RED** (для сервисов, запросов): **R**ate — запросов в секунду, **E**rrors — доля ошибок, **D**uration — распределение времени ответа (p50/p95/p99).
- **USE** (для ресурсов: CPU, память, диск, пул соединений, очередь): **U**tilization — процент занятости, **S**aturation — сколько ждёт в очереди, **E**rrors — ошибки ресурса.
- Плюс **четыре золотых сигнала** Google SRE: latency, traffic, errors, saturation.

### Prometheus

Prometheus периодически опрашивает (scrape, pull-модель) эндпоинт `/metrics` каждого сервиса и хранит временные ряды. Запросы — на PromQL. Grafana рисует дашборды поверх.

Типы метрик:

| Тип       | Что                                            | Пример                                               |
| --------- | ---------------------------------------------- | ---------------------------------------------------- |
| Counter   | Только растёт (сбрасывается при рестарте)      | `http_requests_total`, `commands_processed_total`    |
| Gauge     | Произвольное текущее значение                  | `queue_depth`, `active_sse_connections`, память      |
| Histogram | Распределение по бакетам, считается на сервере | `http_request_duration_seconds`                      |
| Summary   | Квантили, считаются в клиенте                  | Редко: квантили нельзя агрегировать между инстансами |

```ts
import { Counter, Histogram, Gauge, collectDefaultMetrics, register } from 'prom-client';

collectDefaultMetrics(); // CPU, память, event loop lag, GC

export const httpDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 3],
});

export const commandsProcessed = new Counter({
  name: 'worker_commands_total',
  help: 'Processed server commands',
  labelNames: ['type', 'result'], // result: ok | retry | dead
});

export const sseConnections = new Gauge({ name: 'sse_connections', help: 'Open SSE streams' });

// GET /metrics
res.set('Content-Type', register.contentType).send(await register.metrics());
```

PromQL:

```txt
# RPS по маршрутам
sum by (route) (rate(http_request_duration_seconds_count[5m]))
# доля 5xx
sum(rate(http_request_duration_seconds_count{status=~"5.."}[5m]))
  / sum(rate(http_request_duration_seconds_count[5m]))
# p95 latency
histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))
```

::: warning Кардинальность
Каждая уникальная комбинация меток — отдельный ряд. Метка `userId` или `serverId` с миллионом значений взорвёт Prometheus. В метки — только ограниченные множества: маршрут-шаблон (`/servers/:id`, а не реальный URL), метод, статус, тип команды.
:::

### p95/p99

Перцентиль p99 = 300 мс — 99% запросов быстрее 300 мс. Среднее прячет хвосты. Хвост важен: страница делает 20 запросов — шанс, что хотя бы один попадёт в худший 1%, около 18%. Histogram позволяет считать перцентили по всем инстансам сразу.

## Трейсинг

Распределённая трассировка (distributed tracing) показывает путь одного запроса через все сервисы:

- **Trace** — весь путь запроса, один `traceId`.
- **Span** — одна операция внутри trace (HTTP-обработчик, SQL-запрос, publish, обработка сообщения): имя, начало, длительность, атрибуты, родительский span.
- **Context propagation** — передача `traceId` и `spanId` между сервисами.

**OpenTelemetry (OTel)** — открытый стандарт и SDK для трейсов, метрик и логов. Автоинструментация для Node покрывает http, express, mysql2, amqplib и другое. Экспорт по протоколу OTLP в Jaeger, Tempo, Zipkin или облачный бэкенд.

```ts
// tracing.ts — импортировать самым первым, до Nest
import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';

new NodeSDK({
  serviceName: 'minicloud-api',
  traceExporter: new OTLPTraceExporter({ url: 'http://otel-collector:4318/v1/traces' }),
  instrumentations: [getNodeAutoInstrumentations()],
}).start();
```

### Propagation через HTTP

Стандарт W3C Trace Context — заголовок `traceparent`:

```
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             версия-traceId(32 hex)-parentSpanId(16 hex)-флаги(sampled)
```

Входящий запрос с `traceparent` продолжает trace, без него — начинает новый.

### Propagation через RabbitMQ

Брокер не знает про трейсы, контекст кладут в **заголовки сообщения**. Продюсер делает `propagation.inject`, потребитель — `propagation.extract` и создаёт span-потомок (или span со ссылкой — link — для асинхронной связи).

```ts
import { context, propagation, trace } from '@opentelemetry/api';

// producer
const headers: Record<string, string> = {};
propagation.inject(context.active(), headers);
channel.publish(exchange, key, body, { headers: { ...headers, 'x-attempt': 1 } });

// consumer
const parent = propagation.extract(context.active(), msg.properties.headers ?? {});
await context.with(parent, () =>
  trace.getTracer('worker').startActiveSpan('process server.provision', async (span) => {
    try {
      await handler.handle(command);
    } finally {
      span.end();
    }
  }),
);
```

Instrumentation для amqplib делает это автоматически. Итог: в Jaeger видно `POST /servers` (15 мс) → publish → ожидание в очереди → `process server.provision` (4 с) → `UPDATE servers` → publish `server.status`.

**Семплирование (sampling)**: хранить 100% трейсов дорого. Head sampling — решение в начале (1%); tail sampling — в коллекторе после завершения (сохранить все с ошибками и медленные).

## Healthchecks

| Проба     | Вопрос                  | При провале                             |
| --------- | ----------------------- | --------------------------------------- |
| Liveness  | Процесс жив, не завис?  | Перезапустить контейнер                 |
| Readiness | Готов принимать трафик? | Убрать из балансировки, не убивать      |
| Startup   | Закончил запуск?        | Пока не прошла, liveness не проверяется |

Правила:

- **Liveness — дешёвая и без внешних зависимостей.** Если liveness проверяет БД, то при падении БД оркестратор перезапустит все поды разом — и это не поможет, а навредит (каскадный рестарт).
- **Readiness проверяет зависимости**, без которых инстанс бесполезен (БД, брокер).
- Healthcheck-эндпоинт не требует авторизации и не логируется на уровне info (шум).

```yaml
# Kubernetes
livenessProbe:
  httpGet: { path: /api/health/live, port: 3000 }
  periodSeconds: 10
readinessProbe:
  httpGet: { path: /api/health, port: 3000 }
  periodSeconds: 5
```

В Nest для этого есть `@nestjs/terminus` с готовыми индикаторами (TypeORM, HTTP, память, диск).

## Алертинг: SLI, SLO, SLA

- **SLI (Service Level Indicator)** — измеряемый показатель: доля успешных запросов, доля запросов быстрее 300 мс, доля серверов, созданных быстрее 2 минут.
- **SLO (Service Level Objective)** — внутренняя цель по SLI: «99.9% запросов успешны за 30 дней».
- **SLA (Service Level Agreement)** — договор с клиентом с последствиями (компенсации): «99.9% доступности, иначе возврат 10%». SLA всегда мягче SLO, чтобы был запас.
- **Error budget** — допустимая доля неудач: при SLO 99.9% это 0.1%, около 43 минут в месяц. Бюджет есть — можно рисковать релизами; бюджет кончился — заморозка фич, работа над надёжностью.

| Доступность | Простой в месяц | В год     |
| ----------- | --------------- | --------- |
| 99%         | ~7.3 ч          | ~3.65 дня |
| 99.9%       | ~43.8 мин       | ~8.8 ч    |
| 99.99%      | ~4.4 мин        | ~52.6 мин |
| 99.999%     | ~26 с           | ~5.3 мин  |

Хорошие алерты:

- Алертить на **симптомы** (пользователям плохо: ошибки, latency, сожжённый error budget), а не на причины (CPU 80% сам по себе ничего не значит).
- **Burn rate** — скорость сжигания бюджета: быстрое сжигание — пейджинг ночью, медленное — тикет.
- Каждый алерт должен быть **actionable** и иметь runbook — что делать.
- Мало шума: алерт, который игнорируют, хуже отсутствия алерта (alert fatigue).

Пример правила Prometheus:

```yaml
- alert: CommandsDeadLettered
  expr: rabbitmq_queue_messages{queue="worker.server-commands.dlq"} > 0
  for: 5m
  labels: { severity: warning }
  annotations:
    summary: 'Provisioning commands are landing in DLQ'
    runbook: 'https://wiki/runbooks/minicloud-dlq'
```

## Инциденты и postmortem

Процесс инцидента:

1. **Обнаружение** — алерт или жалоба.
2. **Назначение** — дежурный (on-call), роль incident commander, канал инцидента.
3. **Митигация в первую очередь** — откат релиза, переключение, масштабирование, выключение фичи флагом. Сначала остановить кровотечение, потом искать причину.
4. **Коммуникация** — статус-страница, обновления каждые N минут.
5. **Решение и наблюдение.**
6. **Postmortem.**

Postmortem — документ разбора, **blameless** (без поиска виноватых: ищем, почему система позволила ошибиться):

- Таймлайн с временем: обнаружение, митигация, решение.
- Влияние: сколько пользователей, сколько времени, сколько бюджета.
- Корневая причина (root cause) и способствующие факторы — «5 почему».
- Что сработало, что нет.
- Action items с владельцами и сроками: что сделать, чтобы не повторилось и чтобы находили быстрее.

Метрики процесса: MTTD (время до обнаружения), MTTR (время до восстановления), MTBF (между отказами).

## В MiniCloud

Что есть:

- [health.controller.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/health/health.controller.ts) — `GET /api/health` без версии и без авторизации: `SELECT 1` в MySQL + `rabbit.isConnected()`; 200 `ok` или 503 `degraded`. `isConnected()` — это «есть живой канал»: на обрыве соединения канал обнуляется, поэтому во время переподключения к RabbitMQ health честно отдаёт 503 (проверено вживую: остановил брокер — `rabbit: false`, вернул — 200). По смыслу это **readiness**.
- [docker-compose.yml](https://github.com/ScobarDen/minicloud/blob/main/docker-compose.yml) — healthcheck'и у mysql (`mysqladmin ping`), rabbitmq (`rabbitmq-diagnostics -q ping`), api (`wget /api/health`); `depends_on: condition: service_healthy` выстраивает порядок старта. У worker healthcheck нет.
- Логи — встроенный Nest `Logger` (текст, не JSON) с полезным контекстом: в [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts) — тип команды, serverId, номер попытки; в [server-command.handler.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.handler.ts) — каждый переход `from -> to` и пропуск дубликатов.
- `messageId` в каждой команде ([messaging.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/messaging.ts)) — задел для корреляции и дедупликации.
- Аудит-лог бизнес-уровня — таблица `server_events`: кто (`actor`), когда, из какого статуса в какой.
- RabbitMQ management UI на `:15672` — ручной мониторинг очередей, DLQ.

Что бы добавил (готовый ответ на «что улучшил бы»):

1. **Nest Logger → pino** (`nestjs-pino`): JSON, `redact` для `authorization` и `access_token` в query, автоматический HTTP-лог.
2. **Request id interceptor** + `AsyncLocalStorage`, `X-Request-Id` в ответе, `correlationId` в свойствах сообщений RabbitMQ, воркер кладёт его в свои логи.
3. **Метрики** `prom-client`: RED для HTTP, `worker_commands_total{type,result}`, гистограмма длительности provisioning, gauge открытых SSE-соединений; плагин `rabbitmq_prometheus` для глубины очередей, unacked, consumers, DLQ.
4. **Алерты**: DLQ больше 0, consumers = 0 на `worker.server-commands`, серверы в `pending` дольше 5 минут (симптом дыры dual write из ADR-0001), 5xx-доля, p95.
5. **Разделить `/health/live` и `/health/ready`**, добавить healthcheck воркеру (например, файл-heartbeat или маленький HTTP).
6. **OpenTelemetry** с автоинструментацией http, mysql2, amqplib — трейс от клика «Заказать» до `running`.

## Вопросы на собеседовании

::: details Что такое три столпа наблюдаемости?
Логи — детальные записи событий, отвечают «почему». Метрики — числовые агрегаты во времени, отвечают «что и сколько», на них алерты. Трейсы — путь запроса через сервисы, отвечают «где». Вместе: метрика сработала → трейс показал сервис → лог показал ошибку.
:::

::: details Зачем структурированные логи?
JSON с полями можно фильтровать и агрегировать в системе логов: найти все записи по `serverId` или `requestId`, посчитать ошибки по типу. Свободный текст так не разберёшь. В Node — pino, в Nest — nestjs-pino.
:::

::: details Что такое correlation id и как его протащить через очередь?
Сквозной идентификатор запроса: генерируется на входе или берётся из `X-Request-Id`, хранится в AsyncLocalStorage, пишется в каждый лог. В HTTP-вызовах передаётся заголовком, в RabbitMQ — в свойстве `correlationId` или заголовке сообщения; потребитель достаёт его и кладёт в свой контекст.
:::

::: details Что нельзя логировать?
Пароли, токены, API-ключи, заголовки Authorization и Cookie, номера карт, персональные данные без маскирования. Используют redact-списки и логируют выбранные поля, а не объекты целиком.
:::

::: details RED и USE — в чём разница?
RED — для сервисов: rate, errors, duration. USE — для ресурсов: utilization, saturation, errors. RED говорит, плохо ли пользователям; USE помогает найти, какой ресурс упёрся.
:::

::: details Какие типы метрик в Prometheus?
Counter — только растёт, по нему считают rate. Gauge — текущее значение вверх-вниз. Histogram — распределение по бакетам, позволяет считать перцентили и агрегировать по инстансам. Summary — квантили на клиенте, агрегировать нельзя.
:::

::: details Что такое кардинальность метрик и чем она опасна?
Число уникальных комбинаций меток, каждая — отдельный временной ряд. Метки с неограниченными значениями (userId, полный URL) создают миллионы рядов и кладут Prometheus. В метки только ограниченные множества.
:::

::: details Что такое span и trace?
Trace — весь путь одного запроса с общим traceId. Span — одна операция в нём с началом, длительностью, атрибутами и родителем. Из спанов строится дерево, по которому видно, где ушло время.
:::

::: details Как передать контекст трейса через RabbitMQ?
Продюсер инжектит контекст (`traceparent`) в заголовки сообщения через propagation API OpenTelemetry, потребитель извлекает его и создаёт дочерний span или span со ссылкой. Автоинструментация amqplib делает это сама.
:::

::: details Чем liveness отличается от readiness?
Liveness — жив ли процесс; провал означает перезапуск, поэтому проверка должна быть без внешних зависимостей. Readiness — готов ли принимать трафик; проверяет БД и брокер, провал убирает инстанс из балансировки без рестарта. Если в liveness проверять БД, падение БД вызовет каскадный рестарт всех подов.
:::

::: details SLI, SLO, SLA — что это?
SLI — измеряемый показатель качества, например доля успешных запросов. SLO — внутренняя цель по нему, например 99.9% за 30 дней. SLA — договор с клиентом с компенсациями, всегда мягче SLO. Разница между 100% и SLO — error budget.
:::

::: details Что такое error budget и как его использовать?
Допустимая доля ошибок за период: при SLO 99.9% — около 43 минут в месяц. Пока бюджет есть, команда может быстро релизить и рисковать; когда кончился — фокус на надёжности и заморозка рискованных изменений. Алертят по скорости сжигания бюджета.
:::

::: details На что ставить алерты?
На симптомы, которые чувствуют пользователи: ошибки, задержки, сжигание error budget, растущая очередь и DLQ. Каждый алерт должен требовать действия и иметь runbook. Алерты на причины вроде CPU 80% дают шум.
:::

::: details Что такое blameless postmortem?
Разбор инцидента без поиска виноватых: таймлайн, влияние, корневая причина и способствующие факторы, что сработало, action items с владельцами. Цель — понять, почему система позволила ошибке случиться, и исправить систему.
:::

::: details Какой healthcheck в MiniCloud и что бы ты поменял?
`GET /api/health` проверяет MySQL через `SELECT 1` и соединение с RabbitMQ, отдаёт 200 или 503; compose использует его, чтобы фронтенды стартовали после api. По сути это readiness. Я бы разделил на live и ready, добавил healthcheck воркеру и перешёл на `@nestjs/terminus`.
:::

## Шпаргалка

- Метрики — что, трейсы — где, логи — почему.
- Логи: JSON (pino), в stdout, уровни, requestId везде, redact секретов и PII.
- Correlation id: вход → AsyncLocalStorage → логи → заголовки HTTP → `correlationId` в AMQP.
- RED для сервисов, USE для ресурсов, 4 золотых сигнала.
- Prometheus: pull `/metrics`; counter, gauge, histogram (перцентили, агрегируемо), summary.
- Не класть id в метки — кардинальность.
- OTel: trace/span, `traceparent`, inject/extract в заголовки сообщений, семплирование.
- Liveness без зависимостей; readiness с зависимостями.
- SLI → SLO → SLA (мягче). 99.9% ≈ 43 мин/месяц. Error budget, burn rate.
- Алерты на симптомы, actionable, с runbook.
- Инцидент: митигация раньше причины. Postmortem blameless, с action items.

## Почитать

- [Google SRE Book](https://sre.google/sre-book/table-of-contents/) — главы Monitoring Distributed Systems, Service Level Objectives, Postmortem Culture.
- [OpenTelemetry: JavaScript](https://opentelemetry.io/docs/languages/js/)
- [Prometheus: Metric types](https://prometheus.io/docs/concepts/metric_types/)
- [NestJS: Health checks (Terminus)](https://docs.nestjs.com/recipes/terminus)
- [W3C Trace Context](https://www.w3.org/TR/trace-context/)
- [RabbitMQ: Monitoring with Prometheus and Grafana](https://www.rabbitmq.com/docs/prometheus)
