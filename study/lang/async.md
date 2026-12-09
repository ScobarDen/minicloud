# Асинхронность и event loop

JavaScript однопоточный, но Node.js держит тысячи соединений, а вкладка браузера не зависает на `fetch`. Как это работает — event loop. На собесе по JS почти всегда дают задачу «в каком порядке выведет», а на бэкенде ещё спросят про фазы Node, `process.nextTick` и про то, как ограничить параллелизм запросов.

## Event loop: модель в голове

Движок (V8) умеет только одно: выполнять код на **стеке вызовов (call stack)**. Всё «долгое» — таймеры, сеть, диск — делает **окружение (host)**: в браузере это Web APIs, в Node — библиотека **libuv** (пул потоков + системные механизмы epoll/kqueue/IOCP). Когда долгая операция готова, окружение кладёт колбэк в очередь, а **цикл событий (event loop)** забирает его на стек, когда стек пуст.

Аналогия: повар один (поток), он не стоит у духовки — ставит таймер и берётся за следующее блюдо. Звонок таймера — колбэк в очереди.

Очереди:

- **Макрозадачи (macrotasks, tasks)**: `setTimeout`, `setInterval`, I/O, события DOM, `MessageChannel`, в Node — `setImmediate`.
- **Микрозадачи (microtasks)**: колбэки промисов (`then/catch/finally`, продолжение после `await`), `queueMicrotask`, `MutationObserver`. В Node отдельно и ещё раньше — очередь `process.nextTick`.

Алгоритм одной итерации в браузере:

1. Взять **одну** макрозадачу и выполнить её до конца (стек опустел).
2. Выполнить **все** микрозадачи, включая те, что добавились по ходу.
3. Если пора рисовать (обычно ~60 раз в секунду): `requestAnimationFrame` колбэки → пересчёт стилей → layout → paint.
4. Повторить.

```mermaid
flowchart TD
  S["Call stack пуст?"] -->|да| M["Выполнить ВСЕ микрозадачи (Promise.then, await, queueMicrotask)"]
  M --> R{"Пора рисовать?"}
  R -->|да| RAF["requestAnimationFrame → style → layout → paint"]
  R -->|нет| T
  RAF --> T["Взять ОДНУ макрозадачу (setTimeout, I/O, клик)"]
  T --> X["Выполнить её на call stack"]
  X --> S
  W["Web APIs / libuv: таймеры, сеть, диск"] -.->|"колбэк готов"| Q[("Очередь макрозадач")]
  Q -.-> T
```

::: warning Подводный камень
Микрозадачи выполняются до опустошения очереди. Если микрозадача бесконечно ставит новую микрозадачу, ни таймеры, ни отрисовка не случатся никогда — страница зависнет так же, как от `while (true)`. То же самое делает долгий синхронный код: пока стек занят, event loop стоит.
:::

## Event loop в Node.js

У Node цикл разбит на **фазы (phases)**, у каждой своя очередь:

```mermaid
flowchart LR
  T["timers: setTimeout, setInterval"] --> P["pending callbacks: отложенные системные ошибки I/O"]
  P --> I["idle, prepare: внутреннее"]
  I --> PO["poll: новые I/O события, ждём их здесь"]
  PO --> C["check: setImmediate"]
  C --> CL["close callbacks: socket.on('close')"]
  CL --> T
```

- **timers** — колбэки таймеров, у которых истёк порог (порог, а не точное время).
- **poll** — получает новые I/O события и выполняет их колбэки; если делать нечего, цикл ждёт здесь.
- **check** — `setImmediate`, сразу после poll.
- **close callbacks** — события закрытия.

Между **каждым** колбэком любой фазы (с Node 11) Node выполняет: сначала всю очередь `process.nextTick`, затем все микрозадачи промисов.

|       | `process.nextTick`                            | `queueMicrotask` / `Promise.then` | `setImmediate`         | `setTimeout(fn, 0)`       |
| ----- | --------------------------------------------- | --------------------------------- | ---------------------- | ------------------------- |
| Где   | только Node                                   | везде                             | Node (в браузерах нет) | везде                     |
| Когда | сразу после текущей операции, раньше промисов | после nextTick-очереди            | фаза check             | фаза timers, минимум 1 мс |
| Риск  | может «уморить голодом» I/O                   | тоже, но меньше на практике       | нет                    | нет                       |

`setTimeout(fn, 0)` против `setImmediate(fn)`:

- В главном модуле порядок **не определён**: зависит от того, успела ли пройти 1 мс до входа в фазу timers.
- Внутри I/O колбэка (например, `fs.readFile`) `setImmediate` **всегда первый**: после poll идёт check, а timers — только на следующем круге.

```js
const fs = require('node:fs');
fs.readFile(__filename, () => {
  setTimeout(() => console.log('timeout'), 0);
  setImmediate(() => console.log('immediate'));
});
// immediate, timeout — гарантированно
```

::: tip Как сказать на собесе
«`nextTick` — это не тик цикла, а "сразу после текущей операции", раньше промисов. `setImmediate` — "на следующей проверке после I/O". Названия перепутаны исторически. Для новых задач в Node я беру `queueMicrotask` или `setImmediate`, а `nextTick` — только когда нужно выполнить что-то до любого I/O, например эмитнуть событие после того, как пользователь успел подписаться».
:::

## От колбэков к async/await

### Callbacks

Соглашение Node: **error-first callback** `(err, result) => {}`. Проблемы: «пирамида смерти» (callback hell), ручной проброс ошибок, легко вызвать колбэк дважды или ни разу (inversion of control).

```js
fs.readFile('a.json', (err, a) => {
  if (err) return done(err);
  fs.readFile('b.json', (err, b) => {
    if (err) return done(err);
    done(null, [a, b]);
  });
});
```

### Promise

**Промис** — объект-обещание будущего результата. Состояния: `pending` → `fulfilled` (с value) или `rejected` (с reason). Переход однократный, после него промис **settled** и не меняется.

```js
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function promisify(fn) {
  return (...args) =>
    new Promise((resolve, reject) =>
      fn(...args, (err, result) => (err ? reject(err) : resolve(result))),
    );
}
```

Правила цепочки `then`:

- `then` **всегда возвращает новый промис**.
- Вернул значение из обработчика → следующий промис fulfilled с ним.
- Вернул промис/thenable → следующий «подписывается» на него (дождётся).
- Бросил исключение → следующий rejected.
- `catch(fn)` = `then(undefined, fn)`; после `catch` цепочка снова «здорова».
- `finally(fn)` не получает аргументов и **прозрачно пропускает** результат дальше (если сам не бросил).

### async/await

`async` функция всегда возвращает промис. `await x` приостанавливает функцию и продолжает её **микрозадачей**, когда `x` settled. Код до первого `await` выполняется синхронно.

```ts
async function loadServer(id: string) {
  const server = await api.servers.get(id);
  const events = await api.servers.events(id);
  return { server, events };
}
```

### Генераторы как основа async

До `async/await` асинхронность писали на генераторах + «раннере» (библиотека `co`). `await` по сути это `yield`, а движок — встроенный раннер:

```js
function run(genFn) {
  return new Promise((resolve, reject) => {
    const it = genFn();
    function step(method, arg) {
      let res;
      try {
        res = it[method](arg);
      } catch (e) {
        return reject(e);
      }
      if (res.done) return resolve(res.value);
      Promise.resolve(res.value).then(
        (v) => step('next', v),
        (e) => step('throw', e),
      );
    }
    step('next');
  });
}

run(function* () {
  const a = yield fetch('/a').then((r) => r.json());
  const b = yield fetch('/b').then((r) => r.json());
  return [a, b];
});
```

## Обработка ошибок

```ts
async function handle() {
  try {
    const data = await risky(); // await — ошибка попадёт в catch
    return data;
  } catch (e) {
    log(e);
    throw e;
  } finally {
    cleanup();
  }
}
```

**Необработанное отклонение (unhandled rejection)** — промис ушёл в rejected, а `catch` к нему так и не прицепили. В браузере — событие `unhandledrejection`, в Node с версии 15 процесс по умолчанию **падает** (`--unhandled-rejections=throw`). Обработчик на весь процесс: `process.on('unhandledRejection', ...)` — для логирования, а не для «замалчивания».

Частые причины:

- забыли `await` у промиса (floating promise), ошибка ушла в никуда;
- `async` колбэк в `forEach`/`setTimeout`/обработчике события — его промис никто не ждёт;
- создали промис заранее, а `catch` прицепили после `await` другого.

```ts
const a = fetchA(); // уже выполняется
const b = fetchB(); // если B упадёт, пока ждём A — unhandled rejection
await a;
await b;
// правильно: const [ra, rb] = await Promise.all([fetchA(), fetchB()]);
```

::: tip
`void promise` — явный маркер «я сознательно не жду этот промис». Его использует правило ESLint `no-floating-promises`. Но ошибки внутри такой функции надо ловить самому.
:::

### return vs return await в try

```js
async function f() {
  try {
    return Promise.reject(new Error('x'));
  } catch {
    return 'caught';
  }
}
async function g() {
  try {
    return await Promise.reject(new Error('x'));
  } catch {
    return 'caught';
  }
}
f().then(console.log, (e) => console.log('rejected', e.message));
g().then(console.log, (e) => console.log('rejected', e.message));
```

::: details Ответ
`rejected x` и `caught` (порядок между ними: сначала выведется `caught`, промис `f` разрешается на пару микротиков позже из-за усыновления промиса). Без `await` промис возвращается как есть и отклоняется **после** выхода из `try`, поэтому `catch` его не видит. Внутри `try/catch` пиши `return await`; вне `try` разницы по поведению нет.
:::

## Комбинаторы промисов

| Метод                | Ждёт                  | Результат                          | Когда отклоняется                 | Когда брать                                   |
| -------------------- | --------------------- | ---------------------------------- | --------------------------------- | --------------------------------------------- |
| `Promise.all`        | всех                  | массив значений в исходном порядке | при **первой** ошибке (fail-fast) | все результаты обязательны                    |
| `Promise.allSettled` | всех                  | `{ status, value \| reason }[]`    | никогда                           | нужны частичные результаты, массовые операции |
| `Promise.race`       | первого settled       | значение или ошибка первого        | если первый — ошибка              | таймаут                                       |
| `Promise.any`        | первого **успешного** | его значение                       | все упали → `AggregateError`      | зеркала, fallback-источники                   |

```js
const ok = (v, ms) => new Promise((r) => setTimeout(() => r(v), ms));
const fail = (e, ms) => new Promise((_, r) => setTimeout(() => r(new Error(e)), ms));

await Promise.all([ok(1, 30), ok(2, 10)]); // [1, 2] — порядок аргументов, не завершения
await Promise.all([ok(1, 30), fail('x', 10)]); // throws x через 10 мс; ok(1) продолжит работать!
await Promise.allSettled([ok(1, 10), fail('x', 5)]);
// [{ status: 'fulfilled', value: 1 }, { status: 'rejected', reason: Error('x') }]
await Promise.race([ok(1, 30), fail('x', 10)]); // throws x
await Promise.any([fail('a', 5), ok(2, 20)]); // 2
await Promise.any([fail('a', 5), fail('b', 10)]); // AggregateError, e.errors — [a, b]
await Promise.all([]); // [] сразу
```

::: warning Подводный камень
Промисы нельзя «отменить» комбинатором: `Promise.all` отклонился, но остальные запросы продолжают выполняться и тратить ресурсы. Для настоящей отмены нужен `AbortController`.
:::

## Последовательно vs параллельно

```ts
// Последовательно: 3 × 200 мс = 600 мс
for (const id of ids) {
  results.push(await api.servers.get(id));
}

// Параллельно: ~200 мс
const results = await Promise.all(ids.map((id) => api.servers.get(id)));
```

Последовательно — когда шаги зависят друг от друга или важен порядок побочных эффектов. Параллельно — когда независимы. Но `Promise.all` на 10 000 элементов — это 10 000 одновременных запросов: упрёшься в пул соединений БД, rate limit или память.

### Ограничение параллелизма: pLimit

```ts
function pLimit(concurrency: number) {
  let active = 0;
  const queue: Array<() => void> = [];

  const next = () => {
    active--;
    queue.shift()?.();
  };

  return function limit<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const run = () => {
        active++;
        task().then(resolve, reject).finally(next);
      };
      if (active < concurrency) run();
      else queue.push(run);
    });
  };
}

const limit = pLimit(5);
const servers = await Promise.all(ids.map((id) => limit(() => api.servers.get(id))));
```

Важно: в `limit` передаётся **функция**, создающая промис, а не промис. Промис начинает выполняться в момент создания — если создать все сразу, ограничивать уже нечего.

Альтернатива — пачками (chunks): `for (const chunk of chunks) await Promise.all(chunk.map(fn))`. Проще, но медленнее: каждая пачка ждёт самый медленный элемент.

## Отмена и таймауты: AbortController

`AbortController` — стандартный механизм отмены: у контроллера есть `signal`, его передают в `fetch`, `addEventListener`, `setTimeout` из `node:timers/promises`, стримы и большинство API Node. `controller.abort(reason)` — и все подписчики получают отмену (`AbortError`).

```ts
const controller = new AbortController();
const promise = fetch('/api/v1/servers', { signal: controller.signal });
controller.abort(); // fetch отклонится с DOMException name === 'AbortError'

// Таймаут одной строкой:
await fetch(url, { signal: AbortSignal.timeout(5000) });

// Объединить отмену пользователем и таймаут:
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]);
```

Таймаут для любого промиса через `race` (без настоящей отмены работы):

```ts
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
```

::: warning
Без `clearTimeout` таймер держит event loop живым, и Node-процесс не завершится, пока он не сработает.
:::

## Async-итераторы и for await

Асинхронный итератор — `next()` возвращает **промис** `{ value, done }`; протокол — `Symbol.asyncIterator`. `for await...of` перебирает такие источники: стримы Node, `ReadableStream`, async-генераторы.

```ts
async function* allServers(api: ApiClient) {
  for (let page = 1; ; page++) {
    const { items, total, limit } = await api.servers.list({ page, limit: 50 });
    yield* items;
    if (page * limit >= total) return;
  }
}

for await (const server of allServers(api)) {
  if (server.status === 'failed') console.log(server.name);
}
```

```js
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
for await (const line of createInterface({ input: createReadStream('big.log') })) {
  // файл читается построчно, без загрузки целиком в память
}
```

Плюс async-итерации — **backpressure** из коробки: следующая порция читается, только когда тело цикла завершилось.

## debounce и throttle

- **debounce** — выполнить после того, как вызовы **прекратились** на `ms`. Поиск по мере ввода, автосохранение, resize.
- **throttle** — выполнять не чаще раза в `ms`. Scroll, mousemove, отправка координат.

```ts
function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: A) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

function throttle<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastArgs: A;
  return (...args: A) => {
    lastArgs = args;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) {
      last = Date.now();
      fn(...args);
    } else if (!timer) {
      // trailing-вызов, чтобы не потерять последнее значение
      timer = setTimeout(() => {
        last = Date.now();
        timer = undefined;
        fn(...lastArgs);
      }, wait);
    }
  };
}
```

## Retry с exponential backoff

Повтор с экспоненциальной задержкой: `base * 2^attempt`, с потолком и **случайным разбросом (jitter)**, чтобы тысяча клиентов не ударила в восстановившийся сервис одновременно (thundering herd).

```ts
interface RetryOptions {
  retries: number;
  baseMs?: number;
  maxMs?: number;
  shouldRetry?: (error: unknown) => boolean;
  signal?: AbortSignal;
}

async function retry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const { retries, baseMs = 200, maxMs = 10_000, shouldRetry = () => true, signal } = opts;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= retries || !shouldRetry(error) || signal?.aborted) throw error;
      const cap = Math.min(maxMs, baseMs * 2 ** attempt);
      const delay = Math.random() * cap; // full jitter
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

await retry(() => api.plans.list(), {
  retries: 3,
  shouldRetry: (e) => e instanceof ApiClientError && e.status >= 500,
});
```

::: warning
Повторять можно только **идемпотентные** операции (GET, PUT, DELETE) или запросы с ключом идемпотентности. Повтор `POST /servers` без `Idempotency-Key` создаст второй сервер. Ошибки 4xx повторять бессмысленно.
:::

## Задачи «в каком порядке выведет»

### 1. База

```js
console.log(1);
setTimeout(() => console.log(2));
Promise.resolve().then(() => console.log(3));
console.log(4);
```

::: details Ответ
`1 4 3 2`. Синхронный код → микрозадачи → макрозадача.
:::

### 2. Executor промиса синхронный

```js
new Promise((resolve) => {
  console.log(1);
  resolve();
  console.log(2);
}).then(() => console.log(3));
console.log(4);
```

::: details Ответ
`1 2 4 3`. Функция-executor выполняется сразу; `resolve()` не прерывает её.
:::

### 3. async до первого await

```js
async function a() {
  console.log('a1');
  await null;
  console.log('a2');
}
console.log('start');
a();
console.log('end');
```

::: details Ответ
`start a1 end a2`. Код до `await` синхронный, продолжение — микрозадача.
:::

### 4. Таймер из микрозадачи

```js
setTimeout(() => console.log('t1'));
Promise.resolve().then(() => {
  console.log('p1');
  setTimeout(() => console.log('t2'));
});
Promise.resolve().then(() => console.log('p2'));
```

::: details Ответ
`p1 p2 t1 t2`. `t2` встаёт в очередь макрозадач после `t1`.
:::

### 5. Чередование цепочек

```js
Promise.resolve()
  .then(() => console.log(1))
  .then(() => console.log(2));
Promise.resolve()
  .then(() => console.log(3))
  .then(() => console.log(4));
```

::: details Ответ
`1 3 2 4`. Следующий `then` ставится в очередь только после выполнения предыдущего, поэтому цепочки идут «через одну».
:::

### 6. Классика с собеседований

```js
async function async1() {
  console.log('async1 start');
  await async2();
  console.log('async1 end');
}
async function async2() {
  console.log('async2');
}
console.log('script start');
setTimeout(() => console.log('setTimeout'), 0);
async1();
new Promise((resolve) => {
  console.log('promise1');
  resolve();
}).then(() => console.log('promise2'));
console.log('script end');
```

::: details Ответ
`script start`, `async1 start`, `async2`, `promise1`, `script end`, `async1 end`, `promise2`, `setTimeout`. В современных движках `await` нативного промиса занимает один микротик, поэтому `async1 end` раньше `promise2`.
:::

### 7. Ошибки в цепочке

```js
Promise.resolve(1)
  .then(() => {
    throw new Error('boom');
  })
  .then(() => console.log('skipped'))
  .catch((e) => console.log('catch', e.message))
  .then(() => console.log('after'))
  .finally(() => console.log('finally'));
```

::: details Ответ
`catch boom`, `after`, `finally`. Ошибка пропускает `then` до ближайшего `catch`, после него цепочка продолжается как успешная.
:::

### 8. finally прозрачен

```js
Promise.resolve(1)
  .finally(() => 2)
  .then((v) => console.log('a', v));
Promise.reject(1)
  .finally(() => {
    throw 3;
  })
  .catch((v) => console.log('b', v));
```

::: details Ответ
`a 1`, `b 3`. Возвращаемое значение `finally` игнорируется, но брошенная в нём ошибка заменяет результат.
:::

### 9. Возврат промиса из then стоит лишних тиков

```js
Promise.resolve()
  .then(() => {
    console.log(0);
    return Promise.resolve(4);
  })
  .then((x) => console.log(x));
Promise.resolve()
  .then(() => console.log(1))
  .then(() => console.log(2))
  .then(() => console.log(3))
  .then(() => console.log(5))
  .then(() => console.log(6));
```

::: details Ответ
`0 1 2 3 4 5 6`. Когда обработчик возвращает промис, движок «усыновляет» его через дополнительную задачу `PromiseResolveThenableJob` и ещё один `then`, это +2 микротика.
:::

### 10. nextTick против промисов (Node)

```js
// файл script.cjs
Promise.resolve().then(() => console.log('promise'));
process.nextTick(() => console.log('nextTick'));
queueMicrotask(() => console.log('microtask'));
setImmediate(() => console.log('immediate'));
setTimeout(() => console.log('timeout'), 0);
console.log('sync');
```

::: details Ответ
`sync`, `nextTick`, `promise`, `microtask`, затем `timeout` и `immediate` в **неопределённом** порядке (в главном модуле). Нюанс: если это ESM (`.mjs`), модуль сам выполняется внутри промиса, поэтому микрозадачи успеют раньше: `sync promise microtask nextTick ...`.
:::

### 11. await в forEach

```js
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
[1, 2, 3].forEach(async (n) => {
  await sleep(100 - n * 10);
  console.log(n);
});
console.log('done');
```

::: details Ответ
`done 3 2 1`. `forEach` не ждёт промисы колбэков: все три стартуют сразу, завершаются по таймерам. Нужен последовательный `for...of` с `await` или `Promise.all(arr.map(...))`.
:::

### 12. Вложенные микрозадачи раньше таймера

```js
setTimeout(() => console.log('timeout'));
queueMicrotask(() => {
  console.log('m1');
  queueMicrotask(() => console.log('m2'));
});
```

::: details Ответ
`m1 m2 timeout`. Очередь микрозадач опустошается полностью, включая новые.
:::

### 13. Ошибка внутри таймера

```js
try {
  setTimeout(() => {
    throw new Error('late');
  });
} catch (e) {
  console.log('caught');
}
console.log('next');
```

::: details Ответ
`next`, потом необработанная ошибка `late` (в Node процесс упадёт). `try` уже завершился, когда колбэк выполнился в другой макрозадаче.
:::

## В MiniCloud

- [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts) — amqplib вызывает колбэк `consume` синхронно и промис не ждёт, поэтому там `this.onMessage(msg, channel).catch(...)`: осознанный fire-and-forget, но с `.catch`, чтобы ошибка (например, канал умер посреди обработки и `ack` бросил) не стала unhandled rejection и не уронила процесс — сообщение брокер доставит заново. Ошибки самой обработки `onMessage` ловит в `try/catch` вокруг `await this.handler.handle(command)` и решает: ack, повтор через retry-exchange или `nack` в DLQ. `await this.handler.giveUp(command).catch(...)` — ошибка «последнего шанса» только логируется. Сколько сообщений обрабатывается **параллельно**, ограничивает `prefetch` канала ([rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/rabbit/rabbit.service.ts), по умолчанию 5) — это и есть pLimit на уровне брокера.
- [server-command.handler.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.handler.ts) — последовательные `await`: прочитать сервер → перевести в `provisioning` → `await this.simulator.provision()` → перевести в `running`. Здесь последовательность обязательна, шаги зависят друг от друга.
- [simulator.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/simulator.ts) — `new Promise((resolve) => setTimeout(resolve, ...))`: промисификация таймера, классический `sleep`.
- [client.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/client.ts) — `request()` при `401` делает `await options.refreshAccessToken()` и **один раз** повторяет тот же запрос с новым токеном. `response.json().catch(() => null)` — безопасный разбор тела ошибки.
- [auth.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/auth.ts) (panel) — **single-flight**: если пять запросов одновременно получили 401, все они ждут один и тот же промис `refreshing`, а `.finally(() => { refreshing = null })` сбрасывает его. Без этого refresh-токен потратили бы пять раз.
- SSE: на бэке [servers.controller.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.controller.ts) `@Sse('stream')` возвращает RxJS `Observable` из `rabbit.statusEvents$`, отфильтрованный по владельцу. На фронте [servers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/servers.ts) открывает `EventSource`, на `onerror` проверяет `readyState === EventSource.CLOSED` (короткие обрывы браузер переподключает сам, а 401 закрывает поток насовсем), делает refresh и переподключается.
- [ServerView.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/views/ServerView.vue) и [auth.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/auth/auth.service.ts) — `Promise.all` для независимых операций: сервер и его история грузятся параллельно, access и refresh токены подписываются параллельно.
- В api [rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/messaging/rabbit.service.ts) (и так же в воркере) два вида повторов. При старте `connectWithRetry` — цикл до 10 попыток с **фиксированной** паузой 2 с, потом процесс падает. На обрыве соединения `scheduleReconnect` — **exponential backoff** на `setTimeout`: 2 с → 4 с → … → потолок 30 с, без лимита попыток. Jitter нет.

::: tip Что бы улучшил
В `scheduleReconnect` добавить jitter (реализация выше), чтобы несколько реплик api и воркера не переподключались к брокеру синхронно, а в `createApiClient` добавить `AbortSignal` в опции запроса, чтобы Vue-страница отменяла загрузку при уходе с неё.
:::

## Вопросы на собеседовании

::: details Как работает event loop?
JS выполняет код на одном стеке. Долгие операции отдаются окружению — Web APIs или libuv, — и их колбэки попадают в очереди. Когда стек пуст, цикл выполняет все микрозадачи (промисы), в браузере при необходимости рисует кадр, потом берёт одну макрозадачу (таймер, I/O, событие) и повторяет.
:::

::: details Чем микрозадачи отличаются от макрозадач?
Микрозадачи — `then/catch/finally`, продолжения `await`, `queueMicrotask` — выполняются все сразу после текущей задачи и до отрисовки. Макрозадачи — таймеры, I/O, события — по одной за итерацию. Поэтому `Promise.then` всегда раньше `setTimeout(0)`.
:::

::: details Назови фазы event loop в Node.js
timers → pending callbacks → idle/prepare → poll → check → close callbacks. В timers — `setTimeout/setInterval`, в poll — колбэки I/O и ожидание, в check — `setImmediate`. Между колбэками выполняются очередь `process.nextTick` и микрозадачи промисов.
:::

::: details setTimeout(fn, 0) или setImmediate — что раньше?
В главном модуле не определено: зависит от того, прошла ли 1 мс до фазы timers. Внутри I/O колбэка `setImmediate` гарантированно первым, потому что после poll идёт check, а timers — только на следующем круге.
:::

::: details Чем process.nextTick отличается от queueMicrotask?
Оба выполняются до перехода к следующей макрозадаче, но очередь `nextTick` обрабатывается раньше очереди промисов. `nextTick` есть только в Node, и рекурсивный `nextTick` может полностью заблокировать I/O. Для обычной отложенной работы лучше `queueMicrotask` или `setImmediate`.
:::

::: details Какие состояния у промиса?
`pending`, затем ровно один раз `fulfilled` со значением или `rejected` с причиной. После этого промис settled и не меняется: повторные `resolve/reject` игнорируются.
:::

::: details Чем отличаются Promise.all, allSettled, race и any?
`all` ждёт всех и падает на первой ошибке. `allSettled` ждёт всех и никогда не падает, отдаёт статусы. `race` берёт первый завершившийся, успешный или нет — подходит для таймаута. `any` берёт первый успешный и падает `AggregateError`, только если упали все.
:::

::: details Что такое unhandled rejection и как их избегать?
Отклонённый промис, к которому никто не прицепил обработчик. В Node 15+ это роняет процесс. Избегаем: всегда `await` или `return` промис, не передаём `async` колбэки туда, где их не ждут, включаем ESLint `no-floating-promises`, а глобальный `unhandledRejection` используем только для логирования и корректного завершения.
:::

::: details Зачем писать return await внутри try?
Без `await` функция возвращает промис, который отклонится уже после выхода из `try`, и `catch` с `finally` его не увидят. С `return await` ошибка выбрасывается внутри `try` и обрабатывается. Вне `try/catch` разницы в поведении нет, разве что stack trace информативнее с `await`.
:::

::: details Как выполнить 1000 запросов, но не более 10 одновременно?
Пул с ограничением параллелизма: счётчик активных и очередь функций-фабрик промисов; когда задача завершается, берём следующую из очереди. Готовые решения — `p-limit`. Можно и пачками по 10 через `Promise.all`, но это медленнее, потому что каждая пачка ждёт самую долгую задачу.
:::

::: details Как отменить fetch или сделать таймаут?
Через `AbortController`: передаём `signal` в `fetch`, вызываем `abort()`. Для таймаута — `AbortSignal.timeout(ms)`, для объединения сигналов — `AbortSignal.any`. `Promise.race` с таймером только перестаёт ждать результат, но сама операция продолжает выполняться.
:::

::: details Чем debounce отличается от throttle?
Debounce откладывает вызов, пока события не стихнут на заданное время, — поиск по мере ввода. Throttle пропускает вызов не чаще раза в интервал — обработка scroll. Оба реализуются через замыкание с таймером.
:::

::: details Как правильно делать retry?
Повторять только временные ошибки (сеть, 5xx, 429) и только идемпотентные операции. Задержка растёт экспоненциально с потолком и случайным jitter, чтобы клиенты не били синхронно. Ограничиваем число попыток, а после последней — отдаём ошибку или кладём задачу в DLQ.
:::

::: details Что такое for await и где применяется?
Цикл по асинхронным итерируемым объектам, у которых `next()` возвращает промис. Применяется для стримов Node (файлы, HTTP-тела), постраничной загрузки через async-генераторы, чтения очередей. Даёт естественный backpressure: следующая порция читается только после обработки текущей.
:::

::: details Блокирует ли async-функция поток?
Нет, пока ждёт `await`. Но синхронная часть — тяжёлый цикл, `JSON.parse` большого файла, синхронная криптография — блокирует весь event loop, и Node перестаёт отвечать всем клиентам. Тяжёлый CPU выносят в `worker_threads` или отдельный сервис через очередь.
:::

::: details Как SSE связано с асинхронностью и чем отличается от WebSocket?
SSE — это длинный HTTP-ответ `text/event-stream`, по которому сервер шлёт события, а браузерный `EventSource` сам переподключается. Это однонаправленный канал сервер → клиент поверх обычного HTTP. WebSocket — двунаправленный протокол. Для статусов серверов, как в MiniCloud, SSE достаточно и проще: проходит через прокси, не нужна своя логика переподключения.
:::

## Шпаргалка

- Порядок: синхронный код → все микрозадачи → (render) → одна макрозадача → все микрозадачи → ...
- Микро: `then/catch/finally`, после `await`, `queueMicrotask`. Макро: `setTimeout`, I/O, события, `setImmediate`.
- Node: timers → pending → poll → check → close; между колбэками — `nextTick`, затем промисы.
- `setImmediate` vs `setTimeout 0`: в main — случайно, в I/O колбэке — `setImmediate` первым.
- Executor `new Promise` — синхронный. Код `async` до первого `await` — синхронный.
- `then` возвращает новый промис; throw → reject; `catch` «лечит» цепочку; `finally` прозрачен.
- Возврат промиса из `then` = +2 микротика.
- `return await` внутри `try`.
- `all` — fail-fast; `allSettled` — никогда не падает; `race` — первый любой; `any` — первый успешный.
- `forEach` не ждёт async колбэки. Последовательно — `for...of` + `await`; параллельно — `Promise.all(map)`.
- Ограничение параллелизма — передавать фабрики `() => promise`, а не промисы.
- Отмена — `AbortController`, таймаут — `AbortSignal.timeout`.
- Retry: только идемпотентное, exponential backoff + jitter + лимит.
- Node 15+: unhandled rejection роняет процесс.

## Почитать

- [MDN: Using promises](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Using_promises)
- [MDN: In depth — microtasks and the JavaScript runtime](https://developer.mozilla.org/en-US/docs/Web/API/HTML_DOM_API/Microtask_guide/In_depth)
- [Node.js: The Node.js Event Loop](https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick)
- [learn.javascript.ru: Промисы, async/await](https://learn.javascript.ru/async)
- [MDN: AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController)
- [web.dev](https://web.dev/)
