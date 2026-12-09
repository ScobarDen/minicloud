# Node.js

Node — рантайм, на котором живут api и worker MiniCloud. На собесе проверяют, понимаешь ли ты, что внутри: почему один поток держит тысячи соединений, что выполняется в thread pool, чем опасен синхронный код, как работают streams и backpressure, как корректно гасить процесс и искать утечки памяти.

## Архитектура: V8 + libuv

```mermaid
flowchart TB
    JS["Твой JS/TS-код"] --> API["Node API (fs, net, http, crypto, stream)"]
    API --> V8["V8: JIT-компиляция, heap, GC"]
    API --> B["C++ bindings"]
    B --> UV["libuv: event loop"]
    UV --> OS["Сеть: epoll / kqueue / IOCP (неблокирующий I/O ОС)"]
    UV --> TP["Thread pool (4 потока по умолчанию): fs, dns.lookup, crypto, zlib"]
```

- **V8** — движок JS от Chrome: парсит, компилирует JIT в машинный код, управляет кучей (heap) и сборкой мусора (garbage collector, GC).
- **libuv** — C-библиотека, которая даёт event loop и асинхронный I/O.
- **Сеть** (TCP, UDP, HTTP) **не использует thread pool**: libuv отдаёт сокеты механизму ОС — `epoll` (Linux), `kqueue` (macOS/BSD), `IOCP` (Windows) — и получает уведомление «данные готовы». Поэтому один поток держит десятки тысяч соединений.
- **Thread pool** (по умолчанию 4 потока, `UV_THREADPOOL_SIZE`, максимум 1024) — для того, у чего нет нормального асинхронного API в ОС:
  - файловая система `fs.*` (кроме `fs.watch`);
  - `dns.lookup` (использует `getaddrinfo`; а вот `dns.resolve*` идёт по сети без пула);
  - `crypto`: `pbkdf2`, `scrypt`, `randomBytes`, `generateKeyPair` (асинхронные версии);
  - `zlib` (асинхронные методы).

::: warning Подводный камень
4 потока на весь процесс. Если параллельно хешировать много паролей (`bcrypt` с нативным биндингом, `crypto.scrypt`) — они займут пул, и встанут даже чтения файлов и `dns.lookup` при исходящих HTTP-запросах. Лечится `UV_THREADPOOL_SIZE` (ставить до старта процесса) или выносом тяжёлого в отдельный сервис. В MiniCloud `bcryptjs` — чистый JS, он вообще работает в основном потоке, отдавая управление между раундами.
:::

## Однопоточность и блокировка event loop

Твой JS выполняется в **одном** потоке. Пока выполняется синхронный код, event loop стоит: никакие другие запросы, таймеры и коллбэки не обрабатываются.

```ts
app.get('/report', (req, res) => {
  // 2 секунды CPU — все остальные пользователи ждут эти 2 секунды
  const result = heavyCalculation(bigArray);
  res.json(result);
});
```

Что блокирует: тяжёлые циклы, `JSON.parse`/`stringify` мегабайтных объектов, синхронные `fs.readFileSync` в обработчике, `crypto.pbkdf2Sync`, катастрофический бэктрекинг в регулярках (ReDoS), сортировка огромных массивов.

Как лечить:

- **I/O** — всегда асинхронные API (`fs/promises`, драйверы БД).
- **CPU-задачи** — `worker_threads` (пул воркеров, например piscina), отдельный сервис или очередь задач (как worker MiniCloud через RabbitMQ).
- Резать работу на куски и уступать loop через `setImmediate`.
- Мониторить: `perf_hooks.monitorEventLoopDelay()`, метрика event loop lag.

```ts
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

if (isMainThread) {
  const worker = new Worker(new URL(import.meta.url), { workerData: { n: 42 } });
  worker.on('message', (result) => console.log('fib =', result));
} else {
  const fib = (n: number): number => (n < 2 ? n : fib(n - 1) + fib(n - 2));
  parentPort!.postMessage(fib(workerData.n));
}
```

## Фазы event loop

Подробно — в [Асинхронность](/lang/async). Коротко, порядок фаз libuv:

```text
   ┌─► timers            setTimeout / setInterval
   │   pending callbacks отложенные системные коллбэки (ошибки TCP)
   │   idle, prepare     внутреннее
   │   poll              ждём I/O, выполняем I/O-коллбэки
   │   check             setImmediate
   └── close callbacks   socket.on('close')
```

Между каждым коллбэком Node выполняет **`process.nextTick`-очередь**, а затем **микрозадачи** (промисы). Поэтому рекурсивный `nextTick` или бесконечная цепочка промисов могут «заморить голодом» I/O.

```ts
setTimeout(() => console.log('timeout'), 0);
setImmediate(() => console.log('immediate'));
Promise.resolve().then(() => console.log('promise'));
process.nextTick(() => console.log('nextTick'));
// nextTick, promise, затем timeout/immediate (порядок этих двух из главного модуля не гарантирован;
// внутри I/O-коллбэка immediate всегда раньше)
```

## Streams

Поток (stream) — обработка данных кусками (chunks), а не целиком в памяти. Файл на 10 ГБ можно прочитать, сжать и отдать по HTTP, потратив несколько мегабайт RAM.

| Тип       | Что                                    | Примеры                                                  |
| --------- | -------------------------------------- | -------------------------------------------------------- |
| Readable  | источник                               | `fs.createReadStream`, `req` на сервере, `process.stdin` |
| Writable  | приёмник                               | `fs.createWriteStream`, `res` на сервере                 |
| Duplex    | читает и пишет независимо              | TCP-сокет                                                |
| Transform | Duplex, где выход вычисляется из входа | `zlib.createGzip()`, шифрование, парсер CSV              |

**Backpressure (обратное давление)** — когда приёмник медленнее источника. `writable.write()` возвращает `false`, если внутренний буфер переполнен (`highWaterMark`, по умолчанию 16 КБ для байтовых потоков); правильный источник ставит чтение на паузу до события `drain`. Если это игнорировать — данные копятся в памяти до OOM.

`pipeline` делает всё это сам и корректно закрывает все потоки при ошибке (в отличие от `.pipe()`, который при ошибке оставляет висящие потоки):

```ts
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

await pipeline(
  createReadStream('/var/log/huge.log'),
  createGzip(),
  createWriteStream('/tmp/huge.log.gz'),
);
```

Построчное чтение большого файла:

```ts
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const rl = createInterface({ input: createReadStream('events.ndjson'), crlfDelay: Infinity });
let errors = 0;
for await (const line of rl) {
  const event = JSON.parse(line);
  if (event.toStatus === 'failed') errors++;
}
```

Свой Transform:

```ts
import { Transform } from 'node:stream';

const upper = new Transform({
  transform(chunk, _encoding, callback) {
    callback(null, chunk.toString().toUpperCase());
  },
});
```

::: tip
Readable-потоки — асинхронные итераторы, поэтому `for await (const chunk of stream)` — самый читаемый способ потреблять поток, и backpressure соблюдается автоматически.
:::

## Buffer

`Buffer` — кусок сырых байтов вне кучи V8 (подкласс `Uint8Array`). Нужен для файлов, сети, криптографии, бинарных протоколов.

```ts
const buf = Buffer.from(JSON.stringify({ serverId: 's1' })); // UTF-8 по умолчанию
buf.toString('base64');
Buffer.alloc(16); // заполнен нулями
Buffer.allocUnsafe(16); // быстрее, но в нём может быть мусор из старой памяти
Buffer.byteLength('привет'); // 12, а не 6: байты, не символы
```

В MiniCloud так кодируются сообщения RabbitMQ: `Buffer.from(JSON.stringify(payload))` при публикации и `msg.content.toString()` при чтении.

## EventEmitter

База для потоков, серверов, сокетов: подписка `on`/`once`, генерация `emit`.

```ts
import { EventEmitter, once } from 'node:events';

const bus = new EventEmitter();
bus.on('status', (e: { serverId: string }) => console.log(e.serverId));
bus.emit('status', { serverId: 's1' });

const [value] = await once(bus, 'ready'); // дождаться события промисом
```

::: warning

- Событие `'error'` без подписчика **бросает исключение** и может уронить процесс.
- Обработчики вызываются **синхронно** в порядке подписки.
- Забытые `off` — классическая утечка памяти; предупреждение `MaxListenersExceededWarning` (больше 10 слушателей) — повод проверить.
  :::

## process: env, argv, сигналы, graceful shutdown

```ts
process.env.DB_HOST; // всегда строка или undefined
process.argv; // ['node', '/app/dist/main.js', ...аргументы]
process.exitCode = 1; // мягкий выход после опустошения loop (лучше, чем process.exit(1))
process.memoryUsage(); // rss, heapUsed, heapTotal, external
```

**Сигналы**: `SIGTERM` — вежливая просьба завершиться (её шлёт `docker stop`, Kubernetes), `SIGINT` — Ctrl+C, `SIGKILL` — убийство без шансов (Docker шлёт через 10 секунд после SIGTERM).

**Graceful shutdown**: перестать принимать новые запросы → дождаться текущих → закрыть соединения с БД и брокером → выйти.

```ts
const server = app.listen(3000);
process.on('SIGTERM', async () => {
  server.close(); // перестать принимать новые соединения
  await queue.close(); // неподтверждённые сообщения вернутся в очередь
  await db.destroy();
  process.exit(0);
});
```

::: warning
В Docker процесс должен быть PID 1 или получать сигналы: `CMD ["node", "dist/main.js"]` (exec-форма) — сигнал дойдёт; `CMD npm start` или shell-форма — сигнал получит `npm`/`sh`, а Node может так и не узнать о SIGTERM. Подробнее — в [Docker](/devops/docker).
:::

## cluster vs worker_threads vs child_process

| Что         | `cluster`                                           | `worker_threads`                                       | `child_process`                                 |
| ----------- | --------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------- |
| Что создаёт | копии процесса Node                                 | потоки внутри одного процесса                          | любой внешний процесс (`spawn`, `exec`, `fork`) |
| Память      | отдельная у каждого                                 | отдельный V8 isolate, можно делить `SharedArrayBuffer` | отдельная                                       |
| Общение     | IPC                                                 | `postMessage`, передача `ArrayBuffer` без копии        | IPC (fork), stdin/stdout                        |
| Зачем       | использовать все ядра для HTTP-сервера (общий порт) | CPU-задачи без блокировки event loop                   | запустить `ffmpeg`, `git`, скрипт на Python     |
| Сегодня     | чаще заменяют несколькими контейнерами/PM2          | основной способ параллельных вычислений                | интеграция с внешними программами               |

::: tip
В контейнерной инфраструктуре масштабирование «на все ядра» обычно делают репликами контейнера за балансировщиком (`docker compose up --scale api=3`), а не `cluster`: проще, изолированнее, перезапускается оркестратором.
:::

## Модули: ESM и CommonJS

| Что               | CommonJS (CJS)                                                                   | ES Modules (ESM)                               |
| ----------------- | -------------------------------------------------------------------------------- | ---------------------------------------------- |
| Синтаксис         | `require` / `module.exports`                                                     | `import` / `export`                            |
| Загрузка          | синхронная, во время выполнения                                                  | асинхронная, статический анализ (tree-shaking) |
| Top-level await   | нет                                                                              | да                                             |
| `__dirname`       | есть                                                                             | нет → `import.meta.dirname` (Node 20.11+)      |
| Как Node выбирает | `.cjs` или `"type": "commonjs"` (по умолчанию)                                   | `.mjs` или `"type": "module"` в package.json   |
| Совместимость     | `require(esm)` — без флага с Node 22.12 / 20.19 (если в ESM нет top-level await) | `import cjs` работает всегда                   |

В ESM обязательны расширения в относительных импортах (`./config.js`). Поле `exports` в package.json задаёт точки входа пакета и условные экспорты (`import`/`require`). NestJS исторически компилируется в CommonJS — именно так собраны api и worker.

## npm и pnpm

**Semver**: `MAJOR.MINOR.PATCH` — ломающее / новая функциональность / исправление.

| Диапазон  | Разрешает                                    |
| --------- | -------------------------------------------- |
| `^11.0.0` | `>=11.0.0 <12.0.0` (minor и patch)           |
| `~5.7.2`  | `>=5.7.2 <5.8.0` (только patch)              |
| `11.0.0`  | ровно эту версию                             |
| `^0.10.5` | `>=0.10.5 <0.11.0` — для 0.x каретка строже! |

**Lockfile** (`package-lock.json`, `pnpm-lock.yaml`) фиксирует точные версии всего дерева, включая транзитивные. Коммитить обязательно; в CI ставить `npm ci` / `pnpm install --frozen-lockfile` — установка строго по lockfile, падение при расхождении с package.json.

**Workspaces** — несколько пакетов в одном репозитории (монорепо) с общими зависимостями; локальные пакеты связываются симлинками (`"@minicloud/contracts": "workspace:*"`).

**Почему pnpm:**

- **Content-addressable store** — каждая версия пакета хранится на диске один раз (`~/.pnpm-store`), а в `node_modules` проектов — жёсткие ссылки. Быстро и экономно.
- **Симлинки и строгость** — в `node_modules` верхнего уровня лежат только **твои прямые** зависимости, остальное — в `node_modules/.pnpm`. Нельзя случайно импортировать пакет, которого нет в твоём package.json (phantom dependencies), как бывает в «плоском» npm/yarn.
- Удобные фильтры для монорепо: `pnpm --filter @minicloud/api build`, `pnpm -r test`.

## Обработка ошибок

**Операционные ошибки** (operational) — ожидаемые проблемы среды: БД недоступна, таймаут, невалидный ввод, файла нет. Их обрабатывают: ретрай, 503, сообщение пользователю.
**Программистские ошибки** (programmer errors) — баги: `undefined is not a function`, нарушенный инвариант. Их не «обрабатывают», а чинят; процесс в неизвестном состоянии лучше перезапустить.

```ts
process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'unhandled rejection');
  // с Node 15 по умолчанию процесс и так падает
});

process.on('uncaughtException', (err) => {
  logger.fatal(err, 'uncaught exception');
  // состояние неизвестно: залогировать, аккуратно закрыться и выйти, оркестратор перезапустит
  process.exit(1);
});
```

::: warning

- Продолжать работу после `uncaughtException` — плохая идея: могли остаться незакрытые транзакции и полуизменённые объекты.
- `async`-функция в `EventEmitter`-обработчике или `setTimeout` без `try/catch` порождает unhandled rejection.
- `void promise` без `.catch` — та же история. В MiniCloud consumer не ждёт `onMessage(msg, channel)`, но вешает на него `.catch` с warn: ошибки обработки `onMessage` ловит сам, а `.catch` страхует от того, что канал умер посреди обработки и `ack` бросил.
  :::

## Утечки памяти и профилирование

Типичные утечки: растущие глобальные Map/кэши без лимита и TTL, забытые слушатели событий и `setInterval`, замыкания, держащие большие объекты, незавершённые подписки (RxJS `Subject` без `unsubscribe`).

Инструменты:

- `node --inspect dist/main.js` → `chrome://inspect` → Memory (heap snapshot, allocation timeline) и Profiler (CPU).
- Heap snapshot: снять два-три снимка с интервалом под нагрузкой и сравнить (Comparison) — что растёт.
- `node --heapsnapshot-signal=SIGUSR2`, `--heap-prof`, `--cpu-prof` — снимки в проде без отладчика.
- `node --max-old-space-size=1024` — лимит кучи (в контейнерах Node сам учитывает cgroup-лимит, но явный лимит не помешает).
- **clinic.js** (`clinic doctor`, `clinic flame`, `clinic bubbleprof`) — диагностика задержек event loop, flame graph CPU.
- Метрики: `process.memoryUsage()`, `prom-client` (heap, GC, event loop lag) — см. [Наблюдаемость](/scale/observability).

## Производительность

- Никаких `*Sync`-вызовов в обработчиках запросов (на старте приложения — можно).
- `JSON.parse`/`stringify` большого тела блокирует loop: ограничь размер тела (`express.json({ limit: '1mb' })`), стримь большие ответы (NDJSON), отдавай пагинацию.
- Не грузить всю таблицу в память — стримить из БД или читать пачками.
- `Promise.all` для независимых запросов вместо последовательных `await` (как `issueTokens` в MiniCloud подписывает два токена параллельно), но с ограничением конкурентности (`p-limit`) для тысяч задач.
- Keep-alive и пулы соединений к БД и внешним API.
- Кэш горячих данных (см. [Кэширование](/scale/caching)), сжатие и статика — на nginx.
- Не профилируешь — не оптимизируешь.

## Node 22: что нового пригодится

```bash
node --watch dist/main.js        # перезапуск при изменении файлов, без nodemon
node --env-file=.env dist/main.js  # загрузка .env без пакета dotenv
node --test                      # встроенный test runner
node --run build                 # запуск скрипта из package.json (быстрее npm run)
```

```ts
// встроенный fetch (undici), стабилен с Node 21
const res = await fetch('http://api:3000/api/health');

// встроенный test runner
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('skipOf считает смещение', () => {
  assert.equal(skipOf({ page: 3, limit: 20 }), 40);
});
```

Ещё: встроенный `WebSocket`-клиент, `require(esm)` (без флага с 22.12), `glob` в `node:fs`, `navigator`, улучшенный `AbortSignal.timeout()`, нативная поддержка `--experimental-strip-types` для запуска `.ts` (стала включённой по умолчанию в Node 23.6/22.18).

## В MiniCloud

- [package.json](https://github.com/ScobarDen/minicloud/blob/main/package.json) — `"engines": { "node": ">=22" }`, `"packageManager": "pnpm@9.15.9"`, скрипты с фильтрами `pnpm --filter`; [pnpm-workspace.yaml](https://github.com/ScobarDen/minicloud/blob/main/pnpm-workspace.yaml) — пакеты `apps/*`, `packages/*`, связанные через `workspace:*`.
- [apps/api/src/main.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/main.ts) и [apps/worker/src/main.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/main.ts) — `app.enableShutdownHooks()`: на SIGTERM от Docker Nest вызывает `onModuleDestroy`, и `RabbitService` закрывает AMQP-соединение. В воркере неподтверждённые сообщения при этом возвращаются в очередь и достаются другому воркеру.
- [apps/api/Dockerfile](https://github.com/ScobarDen/minicloud/blob/main/apps/api/Dockerfile) — `CMD ["node", "dist/main.js"]` в exec-форме, чтобы сигнал дошёл до Node.
- [config.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/config.ts) — единственное место, где читается `process.env`, с типизацией и значениями по умолчанию.
- [rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/messaging/rabbit.service.ts) — `Buffer.from(JSON.stringify(...))`, `randomUUID` из `node:crypto`, ретраи подключения через `setTimeout` в промисе; RxJS `Subject` как шина событий внутри процесса (аналог EventEmitter), который `complete()`-ится в `onModuleDestroy`.
- CPU-тяжёлая и долгая работа (provisioning) вынесена из HTTP-процесса в отдельный worker через очередь — ответ на «как не блокировать event loop» на уровне архитектуры ([ADR-0003](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0003-separate-worker-process.md)).

Чего нет: streams (большие выгрузки не нужны), `worker_threads`, обработчиков `unhandledRejection`, метрик event loop. Что бы добавил: экспорт истории `server_events` в CSV стримом из БД через `pipeline`, `prom-client` с метриками event loop lag и heap.

## Вопросы на собеседовании

::: details Node однопоточный?
JS выполняется в одном потоке, но сам Node — нет: libuv держит thread pool (по умолчанию 4 потока) для fs, dns.lookup, crypto, zlib, а сетевой I/O делегирует ОС через epoll/kqueue/IOCP. Плюс есть `worker_threads` для параллельного JS.
:::

::: details Что выполняется в thread pool, а что нет?
В пуле: файловые операции, `dns.lookup`, асинхронные `crypto.pbkdf2/scrypt/randomBytes`, `zlib`. Не в пуле: сеть (TCP/UDP/HTTP), таймеры, `dns.resolve`. Это важно: забитый пул тормозит файлы и резолв имён, но не сетевые сокеты.
:::

::: details Почему нельзя блокировать event loop и что делать с CPU-задачей?
Пока выполняется синхронный код, все остальные запросы ждут — латентность растёт у всех. CPU-задачи — в `worker_threads`, отдельный сервис или очередь с воркерами; большие задачи — кусками через `setImmediate`.
:::

::: details Расскажи фазы event loop.
timers → pending callbacks → poll (ожидание и обработка I/O) → check (`setImmediate`) → close callbacks. Между коллбэками выполняются `process.nextTick` и микрозадачи промисов.
:::

::: details Что такое backpressure?
Ситуация, когда потребитель медленнее источника. `write()` возвращает `false` при заполненном буфере, источник должен ждать `drain`. `pipeline` и `for await` делают это автоматически; если игнорировать — память растёт до падения.
:::

::: details Зачем pipeline, если есть pipe?
`pipeline` пробрасывает ошибки и уничтожает все потоки цепочки при сбое, возвращает промис. `.pipe()` ошибки не передаёт, и при сбое в середине остаются открытые дескрипторы и утечки.
:::

::: details Как прочитать файл на 10 ГБ?
Потоком: `createReadStream` (+ `readline` для построчной обработки) с `for await`, не `readFile`. Память — порядка размера буфера.
:::

::: details cluster, worker_threads или child_process?
cluster — несколько процессов Node, делящих порт, для использования всех ядер HTTP-сервером. worker_threads — потоки для CPU-вычислений в одном процессе. child_process — запуск внешних программ. В контейнерах вместо cluster обычно масштабируют реплики.
:::

::: details Как сделать graceful shutdown?
Ловить SIGTERM/SIGINT, перестать принимать соединения, дождаться текущих запросов, закрыть БД, брокер и таймеры, выйти с кодом 0; страховочный таймаут. В Nest — `enableShutdownHooks()` и хуки `onModuleDestroy`/`beforeApplicationShutdown`. В Docker — exec-форма CMD, чтобы сигнал дошёл.
:::

::: details uncaughtException и unhandledRejection — что делать?
Залогировать и завершить процесс: состояние после неожиданной ошибки не гарантировано, оркестратор перезапустит. Операционные ошибки обрабатывать на месте, программистские — чинить.
:::

::: details Как найти утечку памяти?
Увидеть рост heap в метриках, воспроизвести под нагрузкой, снять несколько heap snapshot через `--inspect` и сравнить, найти растущие объекты и их retainers. Частые причины — кэши без лимита, слушатели событий, таймеры, замыкания.
:::

::: details Чем ^ отличается от ~ в package.json?
`^1.2.3` — любые minor и patch внутри 1.x. `~1.2.3` — только patch внутри 1.2.x. Для 0.x каретка разрешает только patch. Точные версии всё равно фиксирует lockfile.
:::

::: details Зачем lockfile и npm ci?
Lockfile фиксирует точные версии всего дерева, чтобы у всех и в CI стояло одно и то же. `npm ci` / `pnpm install --frozen-lockfile` ставят строго по нему и падают, если он не согласован с package.json.
:::

::: details Почему pnpm?
Content-addressable store — одна копия версии пакета на диске, жёсткие ссылки в проекты: быстро и экономно. Строгий `node_modules` на симлинках — нельзя импортировать то, чего нет в зависимостях. Хорошая поддержка монорепо.
:::

::: details ESM или CommonJS?
ESM — стандарт: статические импорты, tree-shaking, top-level await. CJS — исторический формат Node, синхронный `require`. Выбор через `"type"` в package.json или расширения `.mjs/.cjs`. В Node 22 `require(esm)` работает, что упрощает миграцию.
:::

::: details Что такое Buffer?
Массив байтов вне кучи V8, подкласс `Uint8Array`. Для бинарных данных: файлы, сеть, криптография. Важно помнить про кодировки и разницу длины в символах и байтах.
:::

::: details Что нового в Node 22?
Встроенный `fetch` и WebSocket-клиент, стабильный test runner `node:test`, `--watch`, `--env-file`, `node --run`, `require(esm)`, `glob` в fs, поддержка запуска TypeScript со stripping типов.
:::

## Шпаргалка

- Node = V8 (JS, heap, GC) + libuv (event loop, thread pool).
- Сеть — через epoll/kqueue/IOCP без пула; пул (4) — fs, dns.lookup, crypto, zlib.
- Один поток JS: CPU-работа → worker_threads / отдельный сервис / очередь.
- Фазы: timers → pending → poll → check → close; nextTick и промисы — между коллбэками.
- Streams: Readable, Writable, Duplex, Transform; backpressure → `pipeline` / `for await`.
- EventEmitter: `'error'` без слушателя роняет процесс; забытые `off` — утечка.
- SIGTERM → graceful shutdown; в Docker CMD в exec-форме.
- cluster — процессы на ядра; worker_threads — потоки для CPU; child_process — внешние программы.
- `^` — minor+patch, `~` — patch; lockfile + `--frozen-lockfile` в CI.
- pnpm: store + hard links, симлинки, нет phantom dependencies, `--filter`.
- Ошибки: операционные — обработать, программистские — упасть и перезапуститься.
- Утечки: `--inspect`, heap snapshots, clinic.js.
- Node 22: fetch, `node:test`, `--watch`, `--env-file`, `require(esm)`.

## Почитать

- [Node.js: The Node.js Event Loop](https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick)
- [Node.js: Don't Block the Event Loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop)
- [Node.js API docs](https://nodejs.org/docs/latest-v22.x/api/)
- [Node.js: Backpressuring in Streams](https://nodejs.org/en/learn/modules/backpressuring-in-streams)
- [pnpm: Motivation](https://pnpm.io/motivation)
- [roadmap.sh: Node.js](https://roadmap.sh/nodejs)
