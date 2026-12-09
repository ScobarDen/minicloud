# Live-coding: 25 задач

Задачи, которые реально дают на live-coding для JS/fullstack: «что выведет», реализации стандартных утилит, простые алгоритмы, SQL, компонент на React и Vue, типы на TS. Проверяют не память, а то, как ты думаешь вслух, уточняешь условие и проверяешь своё решение.

## Как вести себя на live-coding

1. **Повтори условие своими словами** и задай уточняющие вопросы: какие входные данные, пустой массив, отрицательные числа, нужна ли устойчивость к ошибкам, какие ограничения по времени.
2. **Назови примеры** — один обычный, один граничный. Это потом твои тесты.
3. **Сначала скажи наивное решение и его сложность**, потом улучшай. Рабочее O(n²) лучше недописанного O(n).
4. **Проговаривай** каждое решение: «тут беру Map, потому что нужен поиск за O(1)». Молчание — худшее, что можно делать.
5. **Пиши читаемо**: нормальные имена, маленькие функции. Не надо экономить символы.
6. **Прогони тесты руками**: пройди по коду со своим примером, построчно, вслух. Найти свой баг самому — плюс, а не минус.
7. **Назови сложность** по времени и памяти и что бы улучшил.
8. Застрял — скажи, где именно, и попроси подсказку. Это нормально и лучше, чем 10 минут тишины.

::: tip Шаблон фразы
«Правильно понимаю, что ...? Для пустого входа вернуть ...? Сначала сделаю в лоб за O(n²), потом оптимизирую через хеш-таблицу до O(n)».
:::

## Что выведет

### 1. Event loop

```js
console.log('1');
setTimeout(() => console.log('2'), 0);
Promise.resolve().then(() => console.log('3'));
queueMicrotask(() => console.log('4'));
(async () => {
  console.log('5');
  await null;
  console.log('6');
})();
console.log('7');
```

::: details Подсказка
Сначала весь синхронный код, затем **все** микрозадачи в порядке постановки, затем одна макрозадача. Код async-функции до первого `await` выполняется синхронно.
:::

::: details Ответ
`1 5 7 3 4 6 2`. Синхронно: `1`, тело async до `await` — `5`, `7`. Микрозадачи в порядке постановки: `then` (`3`), `queueMicrotask` (`4`), продолжение после `await` (`6`). Макрозадача таймера — `2`.
:::

Что спросят дальше: куда встанет `process.nextTick` в Node (до промисов), `setImmediate` vs `setTimeout(0)` (в главном модуле порядок не гарантирован, внутри I/O-колбэка `setImmediate` раньше). Подробно — [Асинхронность](/lang/async).

### 2. this

```js
// ES-модуль, значит strict mode
const obj = {
  name: 'obj',
  regular() {
    return this?.name;
  },
  arrow: () => this?.name,
  nested() {
    return [1].map(function () {
      return this?.name;
    })[0];
  },
  nestedArrow() {
    return [1].map(() => this.name)[0];
  },
};
const { regular } = obj;
console.log(obj.regular(), regular(), obj.arrow(), obj.nested(), obj.nestedArrow());
```

::: details Подсказка
`this` обычной функции определяется тем, **как** её вызвали. Стрелка берёт `this` из места, где её **объявили**.
:::

::: details Ответ
`obj undefined undefined undefined obj`. `obj.regular()` — вызов как метод. `regular()` — потерян контекст, в strict mode `this === undefined`. `arrow` объявлена на верхнем уровне модуля, где `this === undefined`. В `nested` колбэк `map` вызывается без контекста. `nestedArrow` берёт `this` из метода — `obj`.
:::

Что спросят дальше: как починить `regular` (`bind`, стрелка в классе), что выведет `setTimeout(obj.regular)`. → [JavaScript](/lang/javascript)

### 3. Замыкания в цикле

```js
for (var i = 0; i < 3; i++) setTimeout(() => console.log(i));
for (let j = 0; j < 3; j++) setTimeout(() => console.log(j));
```

::: details Ответ
`3 3 3`, затем `0 1 2`. `var` — одна переменная на всю функцию, к моменту срабатывания таймеров она равна 3. `let` создаёт новую привязку на каждой итерации, каждое замыкание держит свою. Старый фикс для `var` — IIFE: `(function (i) { setTimeout(() => console.log(i)); })(i)`.
:::

### 4. Hoisting и TDZ

```js
console.log(a);
var a = 1;
console.log(typeof f);
function f() {}
console.log(typeof g);
var g = function () {};
console.log(b);
let b = 2;
```

::: details Ответ
`undefined`, `'function'`, `'undefined'`, затем `ReferenceError`. `var` всплывает со значением `undefined`. Function declaration всплывает целиком. `g` — это `var` с function expression, до присваивания там `undefined`. `let` всплывает, но до объявления находится во временной мёртвой зоне (TDZ).
:::

## Реализовать утилиты

### 5. debounce

Функция вызывается только после того, как вызовы прекратились на `ms` миллисекунд. Пример: поиск при вводе.

::: details Подсказка
Замыкание хранит id таймера; каждый вызов сбрасывает предыдущий таймер и ставит новый.
:::

::: details Решение

```ts
function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const debounced = (...args: A) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  debounced.cancel = () => clearTimeout(timer);
  return debounced;
}

const search = debounce((q: string) => console.log('search', q), 300);
search('a');
search('ab');
search('abc'); // через 300 мс: search abc
```

:::

Сложность: O(1) на вызов. Что спросят: опция `leading` (вызвать сразу на первом вызове), `flush`, сохранение `this` (обычная функция вместо стрелки + `fn.apply(this, args)`), отличие от throttle.

### 6. throttle

Вызывать не чаще одного раза в `ms`. Пример: обработчик scroll/resize.

::: details Подсказка
Помни время последнего вызова. Если интервал прошёл — вызывай сразу. Иначе запомни последние аргументы и запланируй «хвостовой» вызов.
:::

::: details Решение

```ts
function throttle<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendingArgs: A | undefined;

  return (...args: A) => {
    const remaining = ms - (Date.now() - last);
    if (remaining <= 0) {
      clearTimeout(timer);
      timer = undefined;
      last = Date.now();
      fn(...args);
      return;
    }
    pendingArgs = args;
    timer ??= setTimeout(() => {
      last = Date.now();
      timer = undefined;
      fn(...pendingArgs!);
    }, remaining);
  };
}
```

:::

Сложность: O(1). Что спросят: leading/trailing вызовы, чем отличается от debounce («debounce ждёт тишины, throttle ограничивает частоту»), `requestAnimationFrame`-throttle для анимаций.

### 7. Promise.all

::: details Подсказка
Результаты кладутся по индексу, а не по порядку завершения. Счётчик оставшихся. Первая ошибка сразу отклоняет общий промис. Не забудь пустой массив и не-промисы в массиве.
:::

::: details Решение

```ts
function promiseAll<T>(items: readonly (T | PromiseLike<T>)[]): Promise<Awaited<T>[]> {
  return new Promise((resolve, reject) => {
    const results = new Array<Awaited<T>>(items.length);
    let left = items.length;
    if (left === 0) {
      resolve(results);
      return;
    }
    items.forEach((item, index) => {
      Promise.resolve(item).then((value) => {
        results[index] = value;
        left -= 1;
        if (left === 0) resolve(results);
      }, reject);
    });
  });
}
```

:::

Сложность: O(n). Что спросят: почему `Promise.resolve(item)` (поддержать не-промисы и thenable), что происходит с остальными промисами после ошибки (продолжают выполняться, отмены нет), как сделать отмену (`AbortSignal`).

### 8. Promise.allSettled

::: details Подсказка
Преврати каждый промис в промис, который **никогда не отклоняется**, и передай в свой `promiseAll`.
:::

::: details Решение

```ts
type Settled<T> = { status: 'fulfilled'; value: T } | { status: 'rejected'; reason: unknown };

function allSettled<T>(items: readonly (T | PromiseLike<T>)[]): Promise<Settled<Awaited<T>>[]> {
  return promiseAll(
    items.map((item) =>
      Promise.resolve(item).then(
        (value): Settled<Awaited<T>> => ({ status: 'fulfilled', value }),
        (reason: unknown): Settled<Awaited<T>> => ({ status: 'rejected', reason }),
      ),
    ),
  );
}
```

:::

Что спросят: где применить (рассылка уведомлений, где падение одного не должно ронять остальные), как реализовать `Promise.any` и `Promise.race`.

### 9. retry с экспоненциальным backoff

Повторить асинхронную операцию до `retries` раз с растущей задержкой.

::: details Подсказка
Цикл с try/catch. Задержка `base * 2^attempt`, ограниченная сверху, плюс случайный разброс (jitter), чтобы тысячи клиентов не ретраили синхронно.
:::

::: details Решение

```ts
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function retry<T>(
  fn: (attempt: number) => Promise<T>,
  { retries = 3, baseMs = 200, maxMs = 5_000, shouldRetry = (_e: unknown) => true } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= retries || !shouldRetry(error)) throw error;
      const cap = Math.min(maxMs, baseMs * 2 ** attempt);
      await sleep(Math.random() * cap); // full jitter
    }
  }
}

await retry(() => fetch('/api/v1/plans').then((r) => (r.ok ? r.json() : Promise.reject(r))), {
  shouldRetry: (e) => !(e instanceof Response) || e.status >= 500,
});
```

:::

Сложность: время ожидания растёт экспоненциально. Что спросят: какие ошибки ретраить (сеть, 5xx, 429 — да; 4xx — нет), почему ретрай опасен для неидемпотентных операций (нужен `Idempotency-Key`, как в `POST /servers` MiniCloud), как в MiniCloud ретраит воркер (очередь с TTL и счётчиком `x-attempt`, а не `setTimeout`).

### 10. pLimit — ограничение параллелизма

Запустить 100 запросов, но не больше `n` одновременно.

::: details Подсказка
Счётчик активных задач и очередь ожидающих. Когда задача завершается — уменьшить счётчик и запустить следующую.
:::

::: details Решение

```ts
function pLimit(concurrency: number) {
  let active = 0;
  const queue: (() => void)[] = [];

  const next = () => {
    if (active >= concurrency) return;
    queue.shift()?.();
  };

  return function limit<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        active += 1;
        // then(task) ловит и синхронный throw внутри task
        Promise.resolve()
          .then(task)
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            next();
          });
      });
      next();
    });
  };
}

const limit = pLimit(5);
const results = await Promise.all(ids.map((id) => limit(() => fetchServer(id))));
```

:::

Сложность: O(n) по задачам, память O(n) на очередь (`shift` у массива O(n); для больших очередей — связный список или индекс-указатель). Что спросят: зачем вообще (не положить API/БД, rate limits), аналог в RabbitMQ — `prefetch`.

### 11. deepClone

::: details Подсказка
Рекурсия по ключам. Циклические ссылки — `WeakMap` «оригинал → копия». Отдельно Date, Map, Set. Примитивы возвращаем как есть.
:::

::: details Решение

```ts
function deepClone<T>(value: T, seen = new WeakMap<object, unknown>()): T {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value) as T;

  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (value instanceof Map) {
    const copy = new Map();
    seen.set(value, copy);
    value.forEach((v, k) => copy.set(deepClone(k, seen), deepClone(v, seen)));
    return copy as T;
  }
  if (value instanceof Set) {
    const copy = new Set();
    seen.set(value, copy);
    value.forEach((v) => copy.add(deepClone(v, seen)));
    return copy as T;
  }

  const copy: Record<PropertyKey, unknown> = Array.isArray(value)
    ? []
    : Object.create(Object.getPrototypeOf(value));
  seen.set(value, copy);
  for (const key of Reflect.ownKeys(value)) {
    copy[key] = deepClone((value as Record<PropertyKey, unknown>)[key], seen);
  }
  return copy as T;
}
```

:::

Сложность: O(n) по числу узлов. Что спросят: чем плох `JSON.parse(JSON.stringify())` (теряет Date, undefined, Map, падает на циклах), что такое `structuredClone` и почему в проде лучше он, как быть с функциями и классами с приватными полями.

### 12. deepEqual

::: details Подсказка
`Object.is` для примитивов и одинаковых ссылок. Для объектов — одинаковый прототип, одинаковый набор ключей и рекурсивно равные значения.
:::

::: details Решение

```ts
function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();

  const keysA = Reflect.ownKeys(a);
  const keysB = Reflect.ownKeys(b);
  if (keysA.length !== keysB.length) return false;

  const objA = a as Record<PropertyKey, unknown>;
  const objB = b as Record<PropertyKey, unknown>;
  return keysA.every((key) => Object.hasOwn(objB, key) && deepEqual(objA[key], objB[key]));
}

deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }); // true
deepEqual(NaN, NaN); // true — благодаря Object.is
```

:::

Сложность: O(n). Что спросят: циклические ссылки (пара `WeakMap`), Map/Set, почему `Object.is` а не `===` (NaN и `-0`).

### 13. EventEmitter

`on`, `off`, `once`, `emit`, желательно типизированный.

::: details Подсказка
`Map` от имени события к `Set` слушателей. `once` — обёртка, которая отписывается перед вызовом. В `emit` итерируйся по копии, чтобы отписка внутри слушателя не ломала цикл.
:::

::: details Решение

```ts
type Listener = (...args: unknown[]) => void;

class EventEmitter<Events extends Record<string, unknown[]>> {
  private listeners = new Map<keyof Events, Set<Listener>>();

  on<E extends keyof Events>(event: E, fn: (...args: Events[E]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Listener);
    return () => this.off(event, fn);
  }

  off<E extends keyof Events>(event: E, fn: (...args: Events[E]) => void): void {
    this.listeners.get(event)?.delete(fn as Listener);
  }

  once<E extends keyof Events>(event: E, fn: (...args: Events[E]) => void): () => void {
    const off = this.on(event, (...args) => {
      off();
      fn(...args);
    });
    return off;
  }

  emit<E extends keyof Events>(event: E, ...args: Events[E]): void {
    for (const fn of [...(this.listeners.get(event) ?? [])]) fn(...args);
  }
}

const bus = new EventEmitter<{ status: [serverId: string, status: string] }>();
const unsubscribe = bus.on('status', (id, status) => console.log(id, status));
bus.emit('status', 'srv-1', 'running');
unsubscribe();
```

:::

Сложность: `on`/`off` O(1), `emit` O(k) по слушателям. Что спросят: ошибка в одном слушателе (обернуть в try/catch, чтобы не ломать остальных), утечки из-за забытой отписки, `off` с оригинальной функцией после `once` (не найдёт обёртку — хранить связку). Связь с MiniCloud: `statusEvents$` в api — тот же паттерн Observer, только на RxJS `Subject`.

### 14. memoize

::: details Подсказка
`Map` от ключа к результату. Ключ по умолчанию — `JSON.stringify(args)`, но дай передать свою функцию ключа.
:::

::: details Решение

```ts
function memoize<A extends unknown[], R>(
  fn: (...args: A) => R,
  keyOf: (...args: A) => string = (...args) => JSON.stringify(args),
) {
  const cache = new Map<string, R>();
  return (...args: A): R => {
    const key = keyOf(...args);
    if (cache.has(key)) return cache.get(key)!;
    const result = fn(...args);
    cache.set(key, result);
    return result;
  };
}

const slowSquare = (n: number) => n * n;
const fastSquare = memoize(slowSquare);
```

:::

Что спросят: неограниченный рост кэша (LRU, TTL, `WeakMap` для объектных ключей), мемоизация промисов (удалить из кэша при reject, иначе закэшируется ошибка — и это заодно решает «два одновременных запроса за одним ключом»), почему `cache.has` а не проверка на `undefined`.

### 15. curry

`curry(add)(1)(2)(3)` и `curry(add)(1, 2)(3)` дают одно и то же.

::: details Подсказка
Копим аргументы, пока их не меньше, чем `fn.length`, затем вызываем.
:::

::: details Решение

```ts
// Полная типизация curry громоздкая, на собеседовании обычно достаточно этой
function curry(fn: (...args: any[]) => unknown) {
  return function curried(...args: unknown[]): unknown {
    if (args.length >= fn.length) return fn(...args);
    return (...more: unknown[]) => curried(...args, ...more);
  };
}

const add = (a: number, b: number, c: number) => a + b + c;
curry(add)(1)(2)(3); // 6
curry(add)(1, 2)(3); // 6
```

:::

Что спросят: что такое `fn.length` и почему не работает с rest-параметрами и дефолтами, зачем каррирование (частичное применение, композиция), чем curry отличается от partial application.

### 16. flatten

::: details Решение

```ts
function flatten(arr: readonly unknown[], depth = Infinity): unknown[] {
  const result: unknown[] = [];
  for (const item of arr) {
    if (Array.isArray(item) && depth > 0) {
      for (const inner of flatten(item, depth - 1)) result.push(inner);
    } else {
      result.push(item);
    }
  }
  return result;
}

flatten([1, [2, [3, [4]]]]); // [1, 2, 3, 4]
flatten([1, [2, [3, [4]]]], 1); // [1, 2, [3, [4]]]
```

:::

Сложность: O(n) по всем элементам. Что спросят: встроенный `arr.flat(depth)`, итеративная версия со стеком (нет переполнения стека вызовов на глубоких массивах), почему `result.push(...big)` опасен (лимит аргументов функции).

### 17. groupBy

::: details Решение

```ts
function groupBy<T, K extends PropertyKey>(
  items: readonly T[],
  keyOf: (item: T) => K,
): Partial<Record<K, T[]>> {
  const result: Partial<Record<K, T[]>> = {};
  for (const item of items) {
    (result[keyOf(item)] ??= []).push(item);
  }
  return result;
}

groupBy(servers, (s) => s.status); // { running: [...], pending: [...] }
```

:::

Что спросят: встроенные `Object.groupBy` и `Map.groupBy` (ES2024), почему `Partial` (не все ключи присутствуют), то же на SQL — `GROUP BY` в отчёте поддержки MiniCloud.

### 18. LRU-кэш

`get` и `set` за O(1), при переполнении вытесняется давно неиспользованный ключ.

::: details Подсказка
`Map` в JS хранит порядок вставки. «Использовать» ключ — удалить и вставить заново (он станет последним). Самый старый — первый в `map.keys()`.
:::

::: details Решение

```ts
class LRUCache<K, V> {
  private readonly map = new Map<K, V>();

  constructor(private readonly capacity: number) {}

  get(key: K): V | undefined {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key)!;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    else if (this.map.size >= this.capacity) this.map.delete(this.map.keys().next().value!);
    this.map.set(key, value);
  }
}
```

:::

Сложность: O(1) для обеих операций. Что спросят: классическая реализация без `Map` с порядком — хеш-таблица + двусвязный список; где применяется (кэш в памяти процесса, Redis `allkeys-lru`); почему in-memory кэш плохо работает при N инстансах api — [Кэширование](/scale/caching).

### 19. bind

::: details Подсказка
Вернуть функцию, которая вызывает исходную через `apply` с сохранённым `this` и склеенными аргументами.
:::

::: details Решение

```ts
function bind<T, A extends unknown[], B extends unknown[], R>(
  fn: (this: T, ...args: [...A, ...B]) => R,
  thisArg: T,
  ...bound: A
): (...rest: B) => R {
  return function (...rest: B): R {
    return fn.apply(thisArg, [...bound, ...rest]);
  };
}

function greet(this: { name: string }, greeting: string, mark: string) {
  return `${greeting}, ${this.name}${mark}`;
}
const hi = bind(greet, { name: 'Ann' }, 'Hi');
hi('!'); // 'Hi, Ann!'
```

:::

Что спросят: версия через `Function.prototype.myBind`, поведение с `new` (настоящий `bind` игнорирует `thisArg` при вызове через `new`), повторный `bind` не меняет `this`, разница `call`/`apply`/`bind`.

## Алгоритмы

### 20. Two Sum

Найти индексы двух чисел, дающих в сумме `target`.

::: details Подсказка
Наивно — два цикла, O(n²). Лучше: идём по массиву и для каждого числа ищем в `Map` его «пару» `target - x`.
:::

::: details Решение

```ts
function twoSum(nums: readonly number[], target: number): [number, number] | null {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i++) {
    const j = seen.get(target - nums[i]);
    if (j !== undefined) return [j, i];
    seen.set(nums[i], i);
  }
  return null;
}

twoSum([2, 7, 11, 15], 9); // [0, 1]
```

:::

Сложность: O(n) по времени, O(n) по памяти. Что спросят: если массив отсортирован — два указателя за O(1) памяти; все пары; three sum.

### 21. Валидные скобки

`'([]{})'` — true, `'(]'` — false.

::: details Подсказка
Стек: открывающую кладём, на закрывающей снимаем вершину и сравниваем с парой. В конце стек должен быть пуст.
:::

::: details Решение

```ts
function isValid(s: string): boolean {
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const stack: string[] = [];
  for (const ch of s) {
    if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);
    else if (ch in pairs) {
      if (stack.pop() !== pairs[ch]) return false;
    }
  }
  return stack.length === 0;
}
```

:::

Сложность: O(n) время и память. Что спросят: только круглые скобки (хватит счётчика, стек не нужен), где это встречается (парсеры, валидация шаблонов).

### 22. Анаграммы

а) Являются ли две строки анаграммами. б) Сгруппировать слова-анаграммы.

::: details Подсказка
а) Подсчёт символов в `Map` или массиве на 26. б) Ключ группы — отсортированные буквы слова.
:::

::: details Решение

```ts
function isAnagram(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const counts = new Map<string, number>();
  for (const ch of a) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  for (const ch of b) {
    const left = (counts.get(ch) ?? 0) - 1;
    if (left < 0) return false;
    counts.set(ch, left);
  }
  return true;
}

function groupAnagrams(words: readonly string[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const word of words) {
    const key = [...word].sort().join('');
    const group = groups.get(key);
    if (group) group.push(word);
    else groups.set(key, [word]);
  }
  return [...groups.values()];
}

groupAnagrams(['eat', 'tea', 'tan', 'ate', 'nat']); // [['eat','tea','ate'], ['tan','nat']]
```

:::

Сложность: `isAnagram` O(n); `groupAnagrams` O(n · k log k), где k — длина слова (можно O(n · k) с ключом-счётчиком). Что спросят: регистр и пробелы, Unicode (`[...str]` корректно делит суррогатные пары, `str.split('')` — нет).

### 23. Merge Intervals

`[[1,3],[2,6],[8,10],[15,18]]` → `[[1,6],[8,10],[15,18]]`.

::: details Подсказка
Отсортировать по началу. Идти по порядку: если текущий начинается не позже конца последнего в ответе — расширить его, иначе добавить новый.
:::

::: details Решение

```ts
type Interval = [start: number, end: number];

function merge(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const result: Interval[] = [];
  for (const [start, end] of sorted) {
    const last = result.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else result.push([start, end]);
  }
  return result;
}
```

:::

Сложность: O(n log n) из-за сортировки, O(n) память. Что спросят: почему копия перед `sort` (не мутировать вход), касающиеся интервалы `[1,2],[2,3]`, практическое применение — слияние периодов работы сервера для почасового биллинга ([кейс VPS](/interview/system-design-case)).

### 24. Первый неповторяющийся символ

`'minicloud'` → `'m'`; `'aabb'` → `null`.

::: details Решение

```ts
function firstUnique(s: string): string | null {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  for (const ch of s) if (counts.get(ch) === 1) return ch;
  return null;
}
```

:::

Сложность: O(n) время, O(k) память по размеру алфавита. Что спросят: потоковый вариант (символы приходят по одному — `Map` порядка вставки плюс множество повторившихся), вернуть индекс вместо символа.

## Прикладные задачи

### 25a. SQL на схеме MiniCloud

Схема (из миграции `InitSchema`): `plans(id, name, cpu, ram_gb, disk_gb, price_monthly)`, `users(id, email, role, created_at)`, `servers(id, owner_id, plan_id, name, status, ip, idempotency_key, created_at, updated_at)`, `server_events(id, server_id, from_status, to_status, actor, created_at)`.

Задания:

1. Для каждого тарифа — число запущенных (`running`) серверов и месячная выручка с них. Тарифы без серверов тоже показать.
2. Топ-5 клиентов по числу неудалённых серверов.
3. Серверы, зависшие в `pending` дольше 10 минут.
4. Последнее событие каждого сервера.
5. Среднее время провижининга (`pending → provisioning` до `provisioning → running`).

::: details Подсказка
1 — LEFT JOIN, но фильтр по статусу в `ON`, а не в `WHERE`. 4 — оконная функция `ROW_NUMBER()` (MySQL 8). 5 — self join таблицы событий.
:::

::: details Решение

```sql
-- 1. Условие в ON: в WHERE оно отбросило бы тарифы без серверов (LEFT JOIN стал бы INNER)
SELECT p.id, p.name,
       COUNT(s.id)                   AS running,
       COUNT(s.id) * p.price_monthly AS monthly_revenue
FROM plans p
LEFT JOIN servers s ON s.plan_id = p.id AND s.status = 'running'
GROUP BY p.id, p.name, p.price_monthly
ORDER BY monthly_revenue DESC;

-- 2.
SELECT u.email, COUNT(*) AS servers
FROM servers s
JOIN users u ON u.id = s.owner_id
WHERE s.status <> 'deleted'
GROUP BY u.id, u.email
ORDER BY servers DESC
LIMIT 5;

-- 3. Даты хранятся в UTC, поэтому UTC_TIMESTAMP, а не NOW()
SELECT id, owner_id, created_at
FROM servers
WHERE status = 'pending'
  AND created_at < UTC_TIMESTAMP(3) - INTERVAL 10 MINUTE;

-- 4.
SELECT server_id, from_status, to_status, actor, created_at
FROM (
  SELECT e.*,
         ROW_NUMBER() OVER (PARTITION BY server_id ORDER BY created_at DESC, id DESC) AS rn
  FROM server_events e
) ranked
WHERE rn = 1;

-- 5.
SELECT AVG(TIMESTAMPDIFF(MICROSECOND, started.created_at, done.created_at)) / 1e6 AS avg_seconds
FROM server_events started
JOIN server_events done
  ON done.server_id = started.server_id
 AND done.from_status = 'provisioning' AND done.to_status = 'running'
WHERE started.from_status = 'pending' AND started.to_status = 'provisioning';
```

:::

Что спросят: какие индексы помогут (`idx_servers_status` для 3, `idx_server_events_server (server_id, created_at)` для 4), зачем задание 3 вообще — это детектор той самой дыры из ADR-0001 (коммит прошёл, а публикация в RabbitMQ потерялась), что будет в задании 5, если сервер провижинился несколько раз после ретрая поддержки (пары перемешаются — нужно связывать ближайшие события, например через `LEAD()`). Больше — [SQL](/data/sql).

### 25b. React: поиск с debounce и отменой

Поле ввода; через 300 мс после остановки набора — запрос на поиск серверов; устаревший запрос отменяется; показываются загрузка, ошибка и результат.

::: details Подсказка
Хук `useDebouncedValue`. В эффекте по дебаунснутому значению — `AbortController`, в очистке — `abort()`. Ошибку `AbortError` не показывать.
:::

::: details Решение

```tsx
import { useEffect, useState } from 'react';
import type { Page, Server } from '@minicloud/contracts';

function useDebouncedValue<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'done'; items: Server[] };

async function searchServers(q: string, signal: AbortSignal): Promise<Server[]> {
  const res = await fetch(`/api/v1/support/servers?q=${encodeURIComponent(q)}`, {
    signal,
    headers: { Authorization: `Bearer ${localStorage.getItem('accessToken')}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as Page<Server>).items;
}

export function ServerSearch() {
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 300);
  const [state, setState] = useState<State>({ status: 'idle' });

  useEffect(() => {
    if (!q) {
      setState({ status: 'idle' });
      return;
    }
    const controller = new AbortController();
    setState({ status: 'loading' });
    searchServers(q, controller.signal)
      .then((items) => setState({ status: 'done', items }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: String(error) });
      });
    return () => controller.abort();
  }, [q]);

  return (
    <div>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Имя, id или e-mail"
      />
      {state.status === 'loading' && <p>Ищем…</p>}
      {state.status === 'error' && <p role="alert">{state.message}</p>}
      {state.status === 'done' &&
        (state.items.length ? (
          <ul>
            {state.items.map((s) => (
              <li key={s.id}>
                {s.name} — {s.status}
              </li>
            ))}
          </ul>
        ) : (
          <p>Ничего не нашли</p>
        ))}
    </div>
  );
}
```

:::

Что спросят: почему discriminated union для состояния (невозможные комбинации вроде «загрузка и ошибка» не выражаются), что будет без `abort` (race condition: медленный ответ на `ab` перезапишет быстрый на `abc`), как то же сделать на TanStack Query (`queryKey: ['servers', q]`, `queryFn: ({ signal }) => searchServers(q, signal)`, `enabled: !!q` — отмена и кэш из коробки; так устроена консоль поддержки MiniCloud), где хранить строку поиска (в URL — поддержка MiniCloud хранит фильтры в URL). → [React](/frontend/react)

### 25c. Vue: todo-список с computed

Добавить задачу, отметить выполненной, удалить, фильтр «все / активные / выполненные», счётчик оставшихся.

::: details Подсказка
Исходные данные — `ref` с массивом. Всё производное (отфильтрованный список, счётчик) — `computed`, а не отдельные `ref`, которые надо синхронизировать руками.
:::

::: details Решение

```vue
<script setup lang="ts">
import { computed, ref } from 'vue';

interface Todo {
  id: number;
  title: string;
  done: boolean;
}
type Filter = 'all' | 'active' | 'done';

const filters: Filter[] = ['all', 'active', 'done'];
const todos = ref<Todo[]>([]);
const title = ref('');
const filter = ref<Filter>('all');
let nextId = 1;

const visible = computed(() =>
  filter.value === 'all'
    ? todos.value
    : todos.value.filter((t) => (filter.value === 'done' ? t.done : !t.done)),
);
const remaining = computed(() => todos.value.filter((t) => !t.done).length);

function add() {
  const text = title.value.trim();
  if (!text) return;
  todos.value.push({ id: nextId++, title: text, done: false });
  title.value = '';
}

function remove(id: number) {
  todos.value = todos.value.filter((t) => t.id !== id);
}
</script>

<template>
  <form @submit.prevent="add">
    <input v-model="title" placeholder="Что сделать?" />
    <button :disabled="!title.trim()">Добавить</button>
  </form>

  <label v-for="f in filters" :key="f">
    <input v-model="filter" type="radio" :value="f" /> {{ f }}
  </label>

  <ul>
    <li v-for="todo in visible" :key="todo.id">
      <input v-model="todo.done" type="checkbox" />
      <span :class="{ 'todo--done': todo.done }">{{ todo.title }}</span>
      <button type="button" @click="remove(todo.id)">×</button>
    </li>
  </ul>
  <p>Осталось: {{ remaining }}</p>
</template>
```

:::

Что спросят: почему `computed`, а не `watch` + `ref` (кэширование, одна точка правды), сохранение в localStorage (`watch(todos, save, { deep: true })`), вынести логику в composable `useTodos()`, то же на Pinia (как стор `servers` в панели MiniCloud), почему `:key` обязателен в `v-for`. Вариант задачи «счётчик»: `const count = ref(0); const double = computed(() => count.value * 2)`. → [Vue](/frontend/vue)

### 25d. TypeScript: Pick, Omit, DeepReadonly

Реализовать без встроенных utility types.

::: details Подсказка
Pick — mapped type по `K in Keys`. Omit — перемапить ключи через `as` и отфильтровать `never`. DeepReadonly — рекурсия с условным типом, функции не трогать.
:::

::: details Решение

```ts
type MyPick<T, K extends keyof T> = { [P in K]: T[P] };

type MyOmit<T, K extends PropertyKey> = { [P in keyof T as P extends K ? never : P]: T[P] };
// классический вариант: MyPick<T, Exclude<keyof T, K>>

type DeepReadonly<T> = T extends (...args: any[]) => any
  ? T
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

interface Server {
  id: string;
  status: 'pending' | 'running';
  owner: { id: string; tags: string[] };
}

type ServerPreview = MyPick<Server, 'id' | 'status'>; // { id; status }
type ServerWithoutOwner = MyOmit<Server, 'owner'>;
type FrozenServer = DeepReadonly<Server>;

declare const frozen: FrozenServer;
// frozen.owner.tags.push('x'); // ошибка: readonly string[]
```

:::

Что спросят: почему у встроенного `Omit` ограничение `K extends keyof any`, а не `keyof T` (можно опускать несуществующие ключи — иногда это прячет опечатку), разница homomorphic mapped types (сохраняют `?` и `readonly`), как написать `Mutable`, `DeepPartial`, `ReturnType` через `infer`. В MiniCloud `Exclude` и `Pick` встречаются в настоящем коде: `UserCommand = Exclude<ServerCommandType, 'provision'>` и `Partial<Pick<ServerEntity, 'ip'>>` в воркере. → [Продвинутый TypeScript](/lang/typescript-advanced)

## В MiniCloud

Многие задачи — уменьшенные копии реального кода проекта, и это стоит проговаривать на интервью:

- retry с backoff → воркер ретраит через очередь с TTL и заголовок `x-attempt`: [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts).
- pLimit → `prefetch` в [worker rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/rabbit/rabbit.service.ts).
- EventEmitter → `statusEvents$` (RxJS `Subject`) в [api rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/messaging/rabbit.service.ts).
- groupBy → отчёт `GROUP BY` в [support.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/support/support.service.ts).
- retry одного запроса после 401 → обновление токена в [api-client/client.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/client.ts).
- Таблица переходов и `Record` → [server-status.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/server-status.ts).

## Вопросы на собеседовании

::: details Что делать, если не знаешь, как решить задачу?
Проговорить, что понял, разобрать примеры руками, предложить решение в лоб и его сложность. Попросить подсказку, назвав конкретное место, где застрял. Интервьюер оценивает ход мыслей, а не только итог.
:::

::: details Как проверить решение без запуска?
Пройти по коду с конкретным примером построчно, выписывая значения переменных. Отдельно — граничные случаи: пустой вход, один элемент, повторы, отрицательные числа, очень большой вход.
:::

::: details Как оценить сложность рекурсивного решения?
Число вызовов × работа в одном вызове. Память — глубина стека вызовов плюс доп. структуры. Например, flatten — O(n) по времени и O(d) стека по глубине вложенности.
:::

::: details Чем debounce отличается от throttle?
Debounce вызывает функцию после паузы в вызовах — для поиска при вводе, автосохранения. Throttle — не чаще раза в интервал — для scroll, resize, mousemove.
:::

::: details Почему Map, а не объект, в этих задачах?
Map принимает ключи любого типа, хранит порядок вставки, не имеет унаследованных ключей вроде `constructor` и быстрее при частых вставках и удалениях. Порядок вставки — основа LRU на Map.
:::

::: details Как отменить fetch?
`AbortController`: передать `signal` в fetch и вызвать `abort()`. Промис отклонится с `AbortError`, его не надо показывать пользователю как ошибку. TanStack Query передаёт `signal` в `queryFn` сам.
:::

::: details Как бы ты протестировал debounce?
Фейковыми таймерами: `vi.useFakeTimers()` / `jest.useFakeTimers()`, вызвать несколько раз, `advanceTimersByTime(299)` — функция не вызвана, ещё 1 мс — вызвана ровно один раз с последними аргументами.
:::

::: details Какие граничные случаи у Promise.all?
Пустой массив — сразу резолв пустым массивом. Не-промисы в массиве — как уже выполненные. Порядок результатов — по индексу, не по времени. Первая ошибка отклоняет итог, остальные промисы продолжают выполняться.
:::

::: details Как реализовать LRU без Map с порядком вставки?
Хеш-таблица от ключа к узлу двусвязного списка. Голова — самый свежий, хвост — самый старый. Доступ — перенести узел в голову, переполнение — удалить хвост. Все операции O(1).
:::

::: details Почему в SQL-задаче условие в ON, а не в WHERE?
WHERE применяется после LEFT JOIN и отбрасывает строки, где правая сторона NULL, — тарифы без серверов пропадут, LEFT JOIN фактически станет INNER. Условие в ON фильтрует только присоединяемые строки.
:::

## Шпаргалка

- Порядок: уточнить → примеры → в лоб + сложность → оптимизировать → прогнать руками → сложность.
- Event loop: синхронный код → все микрозадачи → одна макрозадача.
- `this`: как вызвали; стрелка — где объявили.
- Хеш-таблица превращает O(n²) в O(n): two sum, анаграммы, первый уникальный.
- Стек: скобки, обход без рекурсии. Сортировка + один проход: интервалы.
- LRU = Map (порядок вставки) или хеш + двусвязный список.
- Утилиты на замыканиях: debounce, throttle, memoize, once, curry.
- Промисы: результаты по индексу, `Promise.resolve(item)`, счётчик оставшихся.
- pLimit: счётчик активных + очередь; retry: экспонента + jitter + ретраить только ретраибельное.
- React-поиск: debounce + `AbortController` + discriminated union состояния.
- Vue: исходное в `ref`, производное в `computed`.
- TS: mapped types, `as` для фильтра ключей, условные типы, `infer`.

## Почитать

- [learn.javascript.ru](https://learn.javascript.ru/) — event loop, замыкания, this, промисы
- [LeetCode: Top Interview Questions](https://leetcode.com/problemset/)
- [TypeScript Handbook: Mapped Types](https://www.typescriptlang.org/docs/handbook/2/mapped-types.html)
- [Type Challenges](https://github.com/type-challenges/type-challenges)
- [Front End Interview Handbook](https://github.com/yangshun/front-end-interview-handbook)
- [MDN: AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController)
