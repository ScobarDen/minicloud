# JavaScript

Фундамент всего стека: Node.js, NestJS, Vue, React и TypeScript в итоге исполняют один и тот же JavaScript. В вакансии прямо написано «уверенное знание JavaScript», поэтому на собесе почти наверняка будут задачи «что выведет?» на приведение типов, замыкания, `this` и прототипы. Эта страница — именно про них. Асинхронность вынесена в [отдельную главу](/lang/async).

## Типы данных

В JS **8 типов**: 7 примитивов (primitive) и объект.

| Тип                    | Пример                   | `typeof`        |
| ---------------------- | ------------------------ | --------------- |
| `undefined`            | `undefined`              | `"undefined"`   |
| `null`                 | `null`                   | `"object"` ⚠️   |
| `boolean`              | `true`                   | `"boolean"`     |
| `number`               | `42`, `NaN`              | `"number"`      |
| `bigint`               | `42n`                    | `"bigint"`      |
| `string`               | `"hi"`                   | `"string"`      |
| `symbol`               | `Symbol("id")`           | `"symbol"`      |
| `object`               | `{}`, `[]`, `new Date()` | `"object"`      |
| (функция — это объект) | `() => {}`               | `"function"` ⚠️ |

Примитивы **иммутабельны** и передаются **по значению**. Объекты передаются **по ссылке** (точнее — копия ссылки, call by sharing).

```js
let s = 'abc';
s[0] = 'X';
console.log(s); // 'abc' — строку нельзя изменить «на месте»

function mutate(obj) {
  obj.x = 1;
  obj = { x: 2 };
}
const o = {};
mutate(o);
console.log(o); // { x: 1 } — переприсвоение параметра не трогает внешнюю ссылку
```

### Странности typeof

```js
typeof null; // 'object' — историческая ошибка первой реализации, не исправят ради совместимости
typeof function () {}; // 'function' — хотя функция это объект
typeof class {}; // 'function' — класс это функция
typeof []; // 'object' — массив проверяй через Array.isArray
typeof NaN; // 'number'
typeof undeclaredVar; // 'undefined' — без ReferenceError (кроме TDZ, см. ниже)
```

Надёжная проверка на `null`: `x === null`. На «объект, но не null»: `x !== null && typeof x === 'object'`. Точный тег: `Object.prototype.toString.call(x)` → `'[object Array]'`, `'[object Date]'`.

## Приведение типов (type coercion)

### == vs ===

- `===` (strict equality) — без приведения: разные типы → `false`.
- `==` (loose equality) — приводит типы по алгоритму: `null == undefined` (и больше ни с чем), boolean → number, string → number, объект → примитив (ToPrimitive).
- `Object.is` — как `===`, но `Object.is(NaN, NaN) === true` и `Object.is(0, -0) === false`.

::: tip Как сказать на собесе
«Использую `===` всегда. Единственное осознанное исключение — `x == null`, оно ловит и `null`, и `undefined` одной проверкой».
:::

### Truthy / falsy

Falsy ровно 8 значений: `false`, `0`, `-0`, `0n`, `''`, `null`, `undefined`, `NaN`. Всё остальное truthy, включая `'0'`, `'false'`, `[]`, `{}`, `new Boolean(false)`.

### ToPrimitive

Когда объект участвует в арифметике или сравнении, JS превращает его в примитив:

1. Если есть `obj[Symbol.toPrimitive](hint)` — вызвать его. Hint: `'number'`, `'string'` или `'default'`.
2. Иначе для hint `'string'`: сначала `toString()`, потом `valueOf()`. Для `'number'`/`'default'` — наоборот.
3. У обычного объекта `valueOf()` возвращает сам объект (не примитив), поэтому срабатывает `toString()` → `'[object Object]'`. У массива `toString()` = `join(',')`.

```js
const money = {
  amount: 100,
  [Symbol.toPrimitive](hint) {
    return hint === 'string' ? `${this.amount} ₽` : this.amount;
  },
};
console.log(+money); // 100
console.log(`${money}`); // '100 ₽'
console.log(money + 1); // 101 (hint 'default')
```

`+` — особый: если хотя бы один операнд после ToPrimitive строка — конкатенация, иначе сложение чисел. Остальные арифметические операторы (`-`, `*`, `/`) всегда приводят к числу.

### Что выведет? (WAT-примеры)

```js
console.log('5' + 2);
console.log('5' - 2);
console.log(true + true);
console.log([] + []);
console.log([] + {});
console.log(+[]);
console.log(+{});
console.log([1, 2] + [3]);
console.log(null + 1);
console.log(undefined + 1);
```

::: details Ответ
`'52'`, `3`, `2`, `''`, `'[object Object]'`, `0`, `NaN`, `'1,23'`, `1` (`null` → `0`), `NaN` (`undefined` → `NaN`).
:::

```js
console.log([] == ![]);
console.log(null == 0);
console.log(null >= 0);
console.log(null == undefined);
console.log(NaN == NaN);
console.log('' == 0);
console.log('0' == false);
console.log([0] == false);
```

::: details Ответ

- `true`: `![]` → `false` → `0`; `[]` → `''` → `0`; `0 == 0`.
- `false`: `null` при `==` равен только `undefined`.
- `true`: операторы сравнения приводят `null` к числу `0`, а `0 >= 0`.
- `true`, `false`, `true` (`''` → `0`), `true` (оба → `0`), `true` (`[0]` → `'0'` → `0`).
  :::

```js
console.log([10, 1, 2].sort());
console.log(['1', '2', '3'].map(parseInt));
console.log(0.1 + 0.2 === 0.3);
console.log(typeof typeof 1);
```

::: details Ответ

- `[1, 10, 2]` — `sort()` без компаратора сравнивает **строки**. Правильно: `.sort((a, b) => a - b)`.
- `[1, NaN, NaN]` — `map` передаёт `(value, index)`, и `parseInt('2', 1)`, `parseInt('3', 2)` дают `NaN`.
- `false` (см. раздел про числа).
- `'string'`.
  :::

## var / let / const, hoisting и TDZ

|                                     | `var`                            | `let`        | `const`                                  |
| ----------------------------------- | -------------------------------- | ------------ | ---------------------------------------- |
| Область видимости                   | функция                          | блок `{}`    | блок `{}`                                |
| Hoisting                            | да, инициализируется `undefined` | да, но в TDZ | да, но в TDZ                             |
| Повторное объявление                | можно                            | нельзя       | нельзя                                   |
| Переприсвоение                      | можно                            | можно        | нельзя (содержимое объекта менять можно) |
| Свойство `window` на верхнем уровне | да                               | нет          | нет                                      |

**Hoisting (поднятие)** — объявления регистрируются при входе в область видимости до выполнения кода. **TDZ (temporal dead zone)** — промежуток от начала блока до строки объявления `let`/`const`/`class`, где обращение к переменной бросает `ReferenceError`.

```js
console.log(a); // ?
var a = 1;

console.log(b); // ?
let b = 2;
```

::: details Ответ
`undefined`, затем `ReferenceError: Cannot access 'b' before initialization`.
:::

```js
foo();
bar();
function foo() {
  console.log('foo');
}
var bar = function () {
  console.log('bar');
};
```

::: details Ответ
`'foo'`, затем `TypeError: bar is not a function`. Function declaration поднимается целиком, а у `var bar` поднимается только объявление со значением `undefined`.
:::

```js
let x = 1;
{
  console.log(typeof x);
  let x = 2;
}
```

::: details Ответ
`ReferenceError`. Внутренний `x` уже «занял» имя в блоке и находится в TDZ, даже `typeof` не спасает.
:::

## Области видимости и замыкания

**Лексическая область видимости (lexical scope)**: функция видит переменные там, где она **написана**, а не там, где вызвана. **Замыкание (closure)** — функция вместе со ссылкой на окружение (lexical environment), в котором её создали. Аналогия: функция уносит с собой рюкзак с переменными родителя.

### Счётчик и приватность

```js
function createCounter() {
  let count = 0; // снаружи недоступно — это и есть приватность
  return {
    inc: () => ++count,
    get: () => count,
  };
}
const c1 = createCounter();
const c2 = createCounter();
c1.inc();
c1.inc();
c2.inc();
console.log(c1.get(), c2.get()); // 2 1 — у каждого вызова своё окружение
```

### Цикл с var и let — классика

```js
for (var i = 0; i < 3; i++) setTimeout(() => console.log(i));
for (let j = 0; j < 3; j++) setTimeout(() => console.log(j));
```

::: details Ответ
`3 3 3`, потом `0 1 2`. `var` — одна переменная на всю функцию, к моменту срабатывания таймеров она уже `3`. `let` в заголовке `for` создаёт **новую привязку на каждую итерацию**. Старое решение для `var` — IIFE: `(function (i) { setTimeout(() => console.log(i)); })(i)`.
:::

### Мемоизация

```js
function memoize(fn) {
  const cache = new Map();
  return function (...args) {
    const key = JSON.stringify(args);
    if (!cache.has(key)) cache.set(key, fn.apply(this, args));
    return cache.get(key);
  };
}
const slowSquare = (n) => {
  for (let i = 0; i < 1e8; i++);
  return n * n;
};
const fastSquare = memoize(slowSquare);
fastSquare(9); // долго
fastSquare(9); // мгновенно из кэша
```

::: warning Подводный камень
Кэш в замыкании растёт бесконечно — это утечка памяти. В проде нужен лимит (LRU) или `WeakMap`, если ключи — объекты.
:::

## this

`this` определяется **способом вызова**, а не местом объявления (кроме стрелок). Четыре правила по убыванию приоритета:

| Правило          | Как вызвали                                       | `this`                                           |
| ---------------- | ------------------------------------------------- | ------------------------------------------------ |
| `new` binding    | `new Fn()`                                        | новый объект                                     |
| Explicit binding | `fn.call(ctx)`, `fn.apply(ctx)`, `fn.bind(ctx)()` | `ctx`                                            |
| Implicit binding | `obj.fn()`                                        | `obj`                                            |
| Default binding  | `fn()`                                            | `undefined` в strict mode, `globalThis` в sloppy |

**Стрелочные функции** своего `this` не имеют: берут его из внешней области на момент создания. `call`/`bind` на них не действуют.

```js
'use strict';
const user = {
  name: 'Ann',
  regular() {
    return this?.name;
  },
  arrow: () => this?.name,
  delayed() {
    setTimeout(() => console.log(this.name));
  },
};
console.log(user.regular());
console.log(user.arrow());
const fn = user.regular;
console.log(fn());
user.delayed();
console.log(user.regular.call({ name: 'Bob' }));
```

::: details Ответ
`'Ann'`, `undefined` (у стрелки `this` модуля/внешней области, а не объекта), `undefined` (потеря контекста: вызов без точки), затем `'Bob'`, и после таймера `'Ann'` (стрелка внутри метода берёт `this` метода).
:::

### Потеря контекста и call / apply / bind

```js
class Logger {
  prefix = '[api]';
  log(msg) {
    console.log(this.prefix, msg);
  }
}
const logger = new Logger();
['a'].forEach(logger.log); // TypeError: this is undefined
['a'].forEach(logger.log.bind(logger)); // [api] a
['a'].forEach((m) => logger.log(m)); // [api] a
```

- `fn.call(ctx, a, b)` — вызвать сейчас, аргументы списком.
- `fn.apply(ctx, [a, b])` — вызвать сейчас, аргументы массивом.
- `fn.bind(ctx, a)` — вернуть **новую** функцию с жёстко привязанным `this` (и частично применёнными аргументами). Повторный `bind` не перепривязывает.

```js
function show() {
  return this.x;
}
const bound = show.bind({ x: 1 }).bind({ x: 2 });
console.log(bound()); // ?
const Bound = function () {
  this.y = 5;
}.bind({ y: 1 });
console.log(new Bound().y); // ?
```

::: details Ответ
`1` — `bind` работает один раз. `5` — `new` сильнее `bind`.
:::

## Прототипы

У каждого объекта есть скрытая ссылка `[[Prototype]]` на другой объект (или `null`). Если свойства нет у объекта, поиск идёт по **цепочке прототипов (prototype chain)**.

- `obj.__proto__` — геттер/сеттер к `[[Prototype]]`, устаревший; используй `Object.getPrototypeOf` / `Object.setPrototypeOf`.
- `Fn.prototype` — обычное свойство **функции**: объект, который станет `[[Prototype]]` у всех `new Fn()`.
- `Object.create(proto)` — создать объект с заданным прототипом. `Object.create(null)` — «голый» словарь без `toString` и прочего.

```js
function Animal(name) {
  this.name = name;
}
Animal.prototype.speak = function () {
  return `${this.name} speaks`;
};

const cat = new Animal('Tom');
console.log(cat.speak());
console.log(Object.getPrototypeOf(cat) === Animal.prototype);
console.log(Animal.prototype.constructor === Animal);
console.log(cat.hasOwnProperty('speak'));
console.log(Object.getPrototypeOf(Object.prototype));
console.log(Object.getPrototypeOf(Function) === Function.prototype);
```

::: details Ответ
`'Tom speaks'`, `true`, `true`, `false` (метод на прототипе, не на объекте), `null` (конец цепочки), `true`.
:::

Что делает `new Fn(args)`: создаёт пустой объект с `[[Prototype]] = Fn.prototype` → вызывает `Fn` с `this` = этот объект → если `Fn` вернула объект, результат — он, иначе созданный объект.

## class — синтаксический сахар

`class` — это функция-конструктор и прототип, но со строгими правилами: тело в strict mode, нельзя вызвать без `new`, объявление в TDZ (не поднимается как function declaration).

```js
class Base {
  static count = 0; // свойство класса, не экземпляра
  #secret = 42; // настоящее приватное поле (hard private)
  name = 'base'; // поле экземпляра
  constructor() {
    Base.count++;
  }
  get secret() {
    return this.#secret;
  }
  static isBase(x) {
    return #secret in x;
  } // ergonomic brand check
}

class Child extends Base {
  constructor() {
    super(); // до super() обращение к this — ReferenceError
    this.kind = 'child';
  }
  toString() {
    return `Child of ${super.toString()}`;
  }
}
```

- `#private` недоступен даже через `obj['#secret']` и не виден в `Object.keys` — в отличие от `private` в TypeScript, который стирается при компиляции.
- Методы класса лежат на прототипе и **не enumerable**; поля — на экземпляре.
- Метод-стрелка в поле (`handle = () => {}`) — привязан к экземпляру, но создаётся заново для каждого объекта и не наследуется через `super`.

```js
class A {
  name = 'A';
  constructor() {
    console.log(this.name);
  }
}
class B extends A {
  name = 'B';
}
new B();
```

::: details Ответ
`'A'`. Поля наследника инициализируются **после** возврата из `super()`, а лог в конструкторе родителя срабатывает раньше.
:::

## Функции

|                            | Declaration | Expression     | Arrow                 |
| -------------------------- | ----------- | -------------- | --------------------- |
| Hoisting                   | целиком     | как переменная | как переменная        |
| Свой `this`                | да          | да             | нет, лексический      |
| `arguments`                | да          | да             | нет                   |
| Можно `new`                | да          | да             | нет (нет `prototype`) |
| Подходит как метод объекта | да          | да             | обычно нет            |

```js
function f(a, b = 2, ...rest) {}
console.log(f.length); // 1 — параметры до первого default/rest

function g(x = Date.now()) {
  return x;
} // default вычисляется при каждом вызове
function h(a, b = a * 2) {
  return b;
} // default видит предыдущие параметры

const sum = (...nums) => nums.reduce((s, n) => s + n, 0); // rest
Math.max(...[1, 5, 3]); // spread
```

`arguments` — псевдомассив (array-like): есть `length` и индексы, но нет `map`. В современном коде заменён на rest-параметры.

## Объекты

### Копирование: shallow vs deep

```js
const src = { a: 1, nested: { b: 2 }, date: new Date(0) };

const shallow = { ...src }; // или Object.assign({}, src)
shallow.nested.b = 99;
console.log(src.nested.b); // 99 — вложенный объект общий

const viaJson = JSON.parse(JSON.stringify(src));
console.log(typeof viaJson.date); // 'string' — Date потерялся

const deep = structuredClone(src);
console.log(deep.date instanceof Date); // true
```

`structuredClone` копирует `Date`, `Map`, `Set`, `RegExp`, типизированные массивы и **циклические ссылки**. Не копирует функции (бросает `DataCloneError`), DOM-узлы, прототипы классов (экземпляр станет обычным объектом), геттеры (копируется значение).

### Freeze, seal, preventExtensions

|                            | Добавлять | Удалять | Менять значения |
| -------------------------- | --------- | ------- | --------------- |
| `Object.preventExtensions` | нет       | да      | да              |
| `Object.seal`              | нет       | нет     | да              |
| `Object.freeze`            | нет       | нет     | нет             |

Все три — **поверхностные** (shallow). В sloppy mode нарушение молча игнорируется, в strict — `TypeError`.

### Дескрипторы свойств, геттеры и сеттеры

У каждого свойства есть дескриптор: `value`, `writable`, `enumerable`, `configurable` (или `get`/`set` для accessor-свойств).

```js
const obj = {};
Object.defineProperty(obj, 'id', { value: 1 });
obj.id = 2;
console.log(obj.id, Object.keys(obj)); // ?
```

::: details Ответ
`1 []`. Через `defineProperty` все флаги по умолчанию `false`: свойство не перезаписывается и не перечисляется.
:::

```js
const temp = {
  _c: 0,
  get f() {
    return this._c * 1.8 + 32;
  },
  set f(v) {
    this._c = (v - 32) / 1.8;
  },
};
temp.f = 212;
console.log(temp._c); // 100
```

### Proxy и Reflect

`Proxy` перехватывает операции над объектом (get, set, has, deleteProperty, apply…) через **ловушки (traps)**. `Reflect` — те же операции в виде функций, удобно звать поведение по умолчанию изнутри ловушки. На Proxy построена реактивность Vue 3 (см. [Vue](/frontend/vue)).

```js
const withValidation = (target) =>
  new Proxy(target, {
    set(obj, key, value, receiver) {
      if (key === 'port' && !Number.isInteger(value)) throw new TypeError('port must be int');
      return Reflect.set(obj, key, value, receiver);
    },
  });
const cfg = withValidation({});
cfg.port = 8080; // ok
cfg.port = '80'; // TypeError
```

## Массивы

| Мутирует исходный                 | Возвращает новый                   |
| --------------------------------- | ---------------------------------- |
| `push`, `pop`, `shift`, `unshift` | `concat`, `slice`                  |
| `splice`                          | `toSpliced` (ES2023)               |
| `sort`                            | `toSorted` (ES2023)                |
| `reverse`                         | `toReversed` (ES2023)              |
| `fill`, `copyWithin`              | `with(index, value)` (ES2023)      |
| —                                 | `map`, `filter`, `flat`, `flatMap` |

```js
const servers = [
  { name: 'web-1', status: 'running', cpu: 2 },
  { name: 'db-1', status: 'stopped', cpu: 4 },
  { name: 'web-2', status: 'running', cpu: 1 },
];
servers.filter((s) => s.status === 'running').map((s) => s.name); // ['web-1', 'web-2']
servers.reduce((sum, s) => sum + s.cpu, 0); // 7
servers.some((s) => s.status === 'stopped'); // true
servers.every((s) => s.cpu > 0); // true
servers.find((s) => s.cpu > 2)?.name; // 'db-1'
servers.findLast((s) => s.status === 'running')?.name; // 'web-2'
[[1, [2]], [3]].flat(Infinity); // [1, 2, 3]
Object.groupBy(servers, (s) => s.status); // { running: [...], stopped: [...] }
```

```js
console.log([].reduce((a, b) => a + b));
console.log([1, 2, 3].at(-1));
console.log(Array(3).map(() => 0));
console.log(Array.from({ length: 3 }, (_, i) => i));
```

::: details Ответ
`TypeError: Reduce of empty array with no initial value` — всегда передавай начальное значение. `3`. `[ <3 empty items> ]` — `map` пропускает дыры (holes). `[0, 1, 2]`.
:::

::: warning Подводный камень
`sort()` и `reverse()` мутируют массив. В React/Vue/Pinia это ломает сравнение по ссылке — используй `toSorted()` или `[...arr].sort()`.
:::

## Деструктуризация, optional chaining и ??

```js
const { name: serverName, ip = 'n/a', ...rest } = { name: 'web', ip: null, cpu: 2 };
console.log(serverName, ip, rest); // ?

let a = 1,
  b = 2;
[a, b] = [b, a]; // swap

function connect({ host = 'localhost', port = 5672 } = {}) {}
```

::: details Ответ
`'web' null { cpu: 2 }`. Значение по умолчанию срабатывает **только для `undefined`**, `null` — это значение.
:::

- `a?.b` — если `a` равно `null`/`undefined`, вся цепочка вернёт `undefined` (short-circuit). Есть `a?.[key]` и `fn?.()`.
- `a ?? b` (nullish coalescing) — `b`, только если `a` равно `null`/`undefined`. `a || b` — если `a` falsy.
- `??=`, `||=`, `&&=` — логическое присваивание.

```js
console.log(0 || 10, 0 ?? 10, '' ?? 'x', null ?? undefined ?? 'z');
```

::: details Ответ
`10 0 '' 'z'`. Смешивать `??` с `||`/`&&` без скобок нельзя — `SyntaxError`.
:::

## Map, Set, WeakMap, WeakSet

|           | Ключи                                           | Итерируется          | Размер  | Держит ключ от GC |
| --------- | ----------------------------------------------- | -------------------- | ------- | ----------------- |
| `Object`  | строки, символы                                 | `Object.keys` и т.п. | вручную | да                |
| `Map`     | любые, порядок вставки                          | да                   | `.size` | да                |
| `Set`     | уникальные значения                             | да                   | `.size` | да                |
| `WeakMap` | только объекты (и незарегистрированные символы) | нет                  | нет     | **нет**           |
| `WeakSet` | только объекты                                  | нет                  | нет     | **нет**           |

```js
const uniq = [...new Set([1, 1, 2, 3, 3])]; // [1, 2, 3]

const meta = new WeakMap();
function track(el) {
  meta.set(el, { clicks: 0 });
}
// когда el удалят и на него не останется ссылок, запись исчезнет вместе с ним
```

`Map` лучше `Object` для словарей с частыми вставками/удалениями и нестроковыми ключами, и в нём нет риска коллизии с `__proto__`.

## Symbol

Уникальный примитив, обычно для ключей «служебных» свойств.

```js
const id = Symbol('id');
const user = { name: 'Ann', [id]: 1 };
console.log(Object.keys(user), JSON.stringify(user)); // ['name'] '{"name":"Ann"}'
console.log(Symbol('x') === Symbol('x'), Symbol.for('x') === Symbol.for('x')); // false true
```

Well-known symbols меняют поведение языка: `Symbol.iterator` (for..of), `Symbol.asyncIterator` (for await), `Symbol.toPrimitive`, `Symbol.hasInstance` (instanceof), `Symbol.toStringTag`.

## Итераторы и генераторы

**Итерируемый (iterable)** — объект с методом `[Symbol.iterator]()`, который возвращает **итератор**: объект с `next()` → `{ value, done }`. Это протокол для `for...of`, spread, деструктуризации, `Array.from`, `Promise.all`.

```js
const range = {
  from: 1,
  to: 3,
  [Symbol.iterator]() {
    let cur = this.from,
      last = this.to;
    return {
      next: () => (cur <= last ? { value: cur++, done: false } : { value: undefined, done: true }),
    };
  },
};
console.log([...range]); // [1, 2, 3]
```

**Генератор** (`function*`) пишет итератор за тебя и умеет приостанавливаться на `yield`.

```js
function* gen() {
  const x = yield 1;
  console.log('got', x);
  yield x * 2;
  return 'end';
}
const it = gen();
console.log(it.next());
console.log(it.next(5));
console.log(it.next());
console.log(it.next());
```

::: details Ответ
`{ value: 1, done: false }`, затем лог `got 5` и `{ value: 10, done: false }`, затем `{ value: 'end', done: true }`, затем `{ value: undefined, done: true }`. Аргумент `next(5)` становится результатом **предыдущего** `yield`. Значение из `return` не попадёт в `for...of`.
:::

Генераторы ленивые: `function* ids() { let i = 0; while (true) yield i++; }` — бесконечная последовательность без бесконечной памяти. Как генераторы стали основой `async/await` — в [Асинхронности](/lang/async).

## ESM vs CommonJS

|                           | ES Modules (ESM)                               | CommonJS (CJS)                     |
| ------------------------- | ---------------------------------------------- | ---------------------------------- |
| Синтаксис                 | `import` / `export`                            | `require` / `module.exports`       |
| Когда разрешаются         | статически, до выполнения                      | динамически, при вызове `require`  |
| Загрузка                  | асинхронная                                    | синхронная                         |
| Привязки                  | **live bindings** (живая ссылка)               | копия значения на момент `require` |
| Top-level `await`         | да                                             | нет                                |
| `__dirname`, `__filename` | нет (`import.meta.dirname`, `import.meta.url`) | да                                 |
| Tree shaking              | да                                             | плохо                              |
| Strict mode               | всегда                                         | только с `'use strict'`            |
| Как Node понимает         | `.mjs` или `"type": "module"`                  | `.cjs` или по умолчанию            |

```js
// counter.mjs
export let count = 0;
export function inc() {
  count++;
}

// main.mjs
import { count, inc } from './counter.mjs';
inc();
console.log(count); // 1 — live binding

// с CommonJS: const { count, inc } = require('./counter.cjs'); inc(); count === 0
```

::: warning Подводный камень
Из CJS нельзя просто `require()` ESM-модуль (в новых Node это стало возможно для модулей без top-level await, но рассчитывать на это в библиотеке рано), а из ESM можно `import` CJS. Поэтому библиотеки часто публикуют **dual package** — обе сборки через поле `exports`.
:::

## Числа: 0.1 + 0.2, NaN, BigInt

`number` — 64-битное число с плавающей точкой IEEE 754. Дроби вроде `0.1` в двоичном виде непредставимы точно.

```js
0.1 + 0.2; // 0.30000000000000004
Math.abs(0.1 + 0.2 - 0.3) < Number.EPSILON; // true — так сравнивают дроби
Number.MAX_SAFE_INTEGER; // 9007199254740991 (2^53 - 1)
9007199254740993; // 9007199254740992 — точность потеряна
(1.005).toFixed(2); // '1.00', а не '1.01'

NaN === NaN; // false
Number.isNaN('abc'); // false — без приведения
isNaN('abc'); // true — с приведением к числу
1 / 0; // Infinity
-0 === 0; // true, но Object.is(-0, 0) === false

10n ** 20n; // 100000000000000000000n
typeof 10n; // 'bigint'
1n + 1; // TypeError: Cannot mix BigInt and other types
JSON.stringify({ big: 1n }); // TypeError: Do not know how to serialize a BigInt
```

::: tip Деньги
Деньги храни в **целых минимальных единицах** (копейках) или в `DECIMAL` в БД, а не в float. В MySQL `BIGINT` приходит в Node строкой именно из-за предела `2^53`.
:::

## JSON-нюансы

```js
JSON.stringify({
  u: undefined,
  f() {},
  s: Symbol('x'), // пропадут
  n: NaN,
  i: Infinity, // станут null
  d: new Date(0), // ISO-строка (у Date есть toJSON)
  m: new Map([[1, 2]]), // {}
  arr: [undefined, () => {}], // [null, null]
});
// '{"n":null,"i":null,"d":"1970-01-01T00:00:00.000Z","m":{},"arr":[null,null]}'
```

- Циклическая ссылка → `TypeError: Converting circular structure to JSON`.
- `toJSON()` на объекте управляет сериализацией; второй аргумент — replacer, третий — отступ.
- `JSON.parse(text, reviver)` — reviver позволяет вернуть `Date` из строк.
- `JSON.parse` на невалидной строке **бросает** — всегда в `try/catch` для внешних данных.

## Date: подводные камни

```js
new Date(2024, 0, 31); // 31 января: месяцы с 0!
new Date(2024, 0, 32); // 1 февраля — переполнение «перекатывается»
new Date('2024-01-01'); // полночь по UTC (date-only ISO трактуется как UTC)
new Date('2024-01-01T00:00'); // полночь по ЛОКАЛЬНОМУ времени
const d = new Date();
d.setDate(d.getDate() + 1); // Date мутабелен — осторожно с общими ссылками
new Date('garbage').getTime(); // NaN — Invalid Date не бросает
```

Правило: по сети и в БД — ISO 8601 в UTC (`toISOString()`), в локальное время переводишь только при показе (`Intl.DateTimeFormat`). Будущее — `Temporal` API.

## Сборка мусора и утечки памяти

V8 использует **достижимость (reachability)**: объект жив, пока до него можно дойти от корней (root set: глобальный объект, стек вызовов, активные замыкания). Алгоритм — **mark-and-sweep** с разделением на поколения (generational GC): молодое поколение (young generation) чистится часто и быстро, выжившие переезжают в старое (old generation). Циклические ссылки GC не мешают.

Типичные утечки:

1. **Глобальные переменные** — случайное `x = 1` без объявления (в sloppy mode) или кэш на уровне модуля.
2. **Забытые таймеры** — `setInterval`, замыкание которого держит большие данные.
3. **Слушатели событий** — `addEventListener`/`emitter.on` без `remove`/`off`; в Node это ещё и предупреждение `MaxListenersExceededWarning`.
4. **Замыкания** — держат всё окружение, если из него используется хотя бы что-то большое.
5. **Растущие Map/массивы-кэши** без лимита.
6. **Отсоединённые DOM-узлы (detached DOM)**, на которые осталась ссылка из JS.
7. **Незакрытые подписки и соединения**: RxJS, WebSocket, EventSource.

```js
function startPolling() {
  const huge = new Array(1e6).fill('x');
  const id = setInterval(() => console.log(huge.length), 1000);
  return () => clearInterval(id); // без вызова cleanup huge живёт вечно
}
```

Как искать: Chrome DevTools → Memory → Heap snapshot (сравнить два снимка), в Node — `node --inspect` и тот же DevTools, `process.memoryUsage()`.

## Строгий режим (strict mode)

Включается `'use strict'` в начале файла/функции; в ESM-модулях и телах классов включён автоматически.

- Присваивание необъявленной переменной → `ReferenceError` (а не новая глобальная).
- `this` в обычном вызове функции → `undefined`, а не `globalThis`.
- Запись в read-only свойство или во frozen-объект → `TypeError` вместо молчания.
- Запрещены `with`, дублирующиеся имена параметров, восьмеричные литералы `010`.
- `arguments` не синхронизирован с параметрами, `eval` не создаёт переменных снаружи.

## В MiniCloud

- [server-status.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/server-status.ts) — `InvalidStatusTransitionError extends Error` с вызовом `super(...)` и выставлением `this.name`: правильный способ сделать свой класс ошибки. `SERVER_TRANSITIONS[from].includes(to)` — поиск в массиве как реализация машины состояний.
- [errors.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/errors.ts) — `ApiClientError` с геттером `status`, который читает `this.body.statusCode`.
- [client.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/client.ts) — `createApiClient` это **фабрика на замыканиях**: `baseUrl`, `doFetch`, `send` и `request` живут в замыкании, наружу отдаётся только объект методов. Плюс `options.baseUrl ?? ''`, `options.getAccessToken?.() ?? null`, rest/spread заголовков `{ Accept: ..., ...opts.headers }`.
- [auth.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/auth.ts) (panel) — модульная переменная `refreshing` и `refreshing ??= this.renewTokens().finally(...)`: замыкание уровня модуля и логическое присваивание.
- [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts) — `JSON.parse` в `try/catch` («ядовитое» сообщение уходит в DLQ) и `Number(msg.properties.headers?.[ATTEMPT_HEADER] ?? 1)`.
- [servers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/servers.ts) (panel) — `EventSource` хранится вне реактивного state и закрывается в `disconnectStream()`: пример борьбы с утечкой соединения.
- [mappers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/mappers.ts) — `createdAt.toISOString()`: даты по сети только ISO-строками, контракты объявляют их как `string`.
- ESM/CJS вживую: `packages/contracts` объявлен `"type": "module"` и через `exports` отдаёт обе сборки (`dist/index.js` и `dist/index.cjs`), потому что `apps/api` и `apps/worker` компилируются в CommonJS (`"module": "CommonJS"` в их tsconfig), а фронтенды собирает Vite как ESM.

::: tip Как рассказать
«Общий пакет контрактов у нас dual package: Nest-приложения на CommonJS, фронты на ESM, поэтому tsup собирает обе версии, а поле `exports` в package.json выбирает нужную через условия `import`/`require`».
:::

Чего нет: `Proxy` руками в проекте не используется (но им пользуется Vue в panel), `WeakMap` тоже. Хороший пример «что бы улучшил»: цена тарифа `priceMonthly: number` в [plan.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/plan.ts) хранится числом «для простоты» — в реальном биллинге это целые копейки или строка-decimal.

## Вопросы на собеседовании

::: details Какие типы данных есть в JavaScript?
Семь примитивов: `undefined`, `null`, `boolean`, `number`, `bigint`, `string`, `symbol` — и `object`. Функции, массивы, даты — это объекты. Примитивы иммутабельны и сравниваются по значению, объекты — по ссылке.
:::

::: details Почему typeof null === 'object'?
Это баг первой реализации: значения хранились с тегом типа, у объектов тег был 0, а `null` представлялся нулевым указателем, то есть тоже с тегом 0. Исправлять не стали, чтобы не сломать веб. Поэтому `null` проверяют через `=== null`.
:::

::: details Чем == отличается от ===?
`===` сравнивает без приведения типов. `==` перед сравнением приводит: `null` и `undefined` равны только друг другу, boolean и строки идут в число, объекты — в примитив через ToPrimitive. Я пишу `===`, кроме `x == null` для проверки сразу на `null` и `undefined`.
:::

::: details Что такое замыкание и где оно применяется на практике?
Функция вместе с лексическим окружением, в котором её создали: она помнит переменные родителя даже после того, как родитель завершился. Применения: приватное состояние (фабрики, модули), мемоизация, каррирование и частичное применение, debounce/throttle, обработчики событий с контекстом. Минус — замыкание может держать в памяти большие объекты.
:::

::: details Что такое hoisting и TDZ?
Hoisting — регистрация объявлений при входе в область видимости до выполнения кода. `var` поднимается со значением `undefined`, function declaration — целиком. `let`, `const` и `class` тоже регистрируются, но до строки объявления находятся во временной мёртвой зоне, обращение к ним бросает `ReferenceError`.
:::

::: details Как определяется this?
По способу вызова: `new` → новый объект; `call/apply/bind` → переданный контекст; вызов через точку `obj.fn()` → `obj`; простой вызов → `undefined` в strict mode. У стрелочных функций своего `this` нет, он берётся из внешней области и не меняется даже через `bind`.
:::

::: details Чем отличаются call, apply и bind?
`call` и `apply` вызывают функцию сразу с заданным `this`, разница только в передаче аргументов: списком или массивом. `bind` ничего не вызывает, а возвращает новую функцию с навсегда привязанным `this` и, опционально, частью аргументов. Повторный `bind` не перепривязывает, а `new` игнорирует привязанный `this`.
:::

::: details Объясни разницу между prototype и **proto**
`prototype` — свойство функции-конструктора: объект, который станет прототипом созданных через `new` экземпляров. `__proto__` — устаревший аксессор к внутреннему `[[Prototype]]` любого объекта, то есть ссылка на объект, где дальше искать свойства. Значит `new Fn().__proto__ === Fn.prototype`. В коде правильнее `Object.getPrototypeOf`.
:::

::: details Класс в JS — это просто сахар над прототипами?
В основном да: методы ложатся на `prototype`, `extends` выстраивает цепочку прототипов. Но есть отличия: класс нельзя вызвать без `new`, тело в strict mode, объявление в TDZ, методы не enumerable, есть настоящие приватные поля `#x` и `super`, которые на чистых функциях не воспроизвести один-в-один.
:::

::: details Чем стрелочная функция отличается от обычной?
Нет своего `this`, `arguments`, `super` и `new.target` — всё берётся лексически. Нет `prototype`, поэтому нельзя вызвать с `new`. Удобна для колбэков, где нужен `this` внешнего метода, и неудобна как метод объекта.
:::

::: details Как сделать глубокую копию объекта?
`structuredClone(obj)` — встроенный и правильный способ: понимает `Date`, `Map`, `Set`, циклы. Не копирует функции и теряет классы. `JSON.parse(JSON.stringify())` теряет `undefined`, функции, `Date` превращает в строку и падает на циклах. Spread и `Object.assign` — только поверхностная копия.
:::

::: details Почему 0.1 + 0.2 !== 0.3 и как с этим жить?
Числа — двоичный float64, а `0.1` в двоичной системе — бесконечная дробь, при округлении копится погрешность. Сравнивают через `Math.abs(a - b) < Number.EPSILON`, деньги держат в целых копейках или decimal на стороне БД, для больших целых есть `BigInt`.
:::

::: details Чем Map отличается от объекта, а WeakMap от Map?
`Map` хранит ключи любого типа, помнит порядок вставки, имеет `size` и итерируется, у него нет унаследованных ключей. `WeakMap` принимает только объекты в качестве ключей и держит их слабо: если на ключ больше нет ссылок, запись соберёт GC. Поэтому `WeakMap` нельзя перебрать и узнать размер. Применение — метаданные и кэш к объектам без утечек.
:::

::: details Что такое итератор и генератор?
Итератор — объект с методом `next()`, который возвращает `{ value, done }`. Итерируемый объект — тот, у кого есть `[Symbol.iterator]()`, его понимают `for...of` и spread. Генератор — функция со звёздочкой, которая возвращает итератор и может приостанавливаться на `yield`, получая значения через `next(x)`. Используется для ленивых последовательностей и лёг в основу `async/await`.
:::

::: details Чем ESM отличается от CommonJS?
ESM — статические `import/export`, разбираются до выполнения, загрузка асинхронная, экспорт — живые привязки, есть top-level await и tree shaking. CommonJS — синхронный `require` во время выполнения, экспорт — копия значения в момент вызова. В Node тип выбирается расширением `.mjs/.cjs` или полем `"type"` в package.json.
:::

::: details Какие бывают утечки памяти в JS и как их искать?
Забытые таймеры и слушатели, растущие кэши без лимита, случайные глобальные переменные, замыкания на большие объекты, detached DOM-узлы, незакрытые подписки и сокеты. Ищу через heap snapshot в DevTools (сравниваю снимки до и после действия), в Node — `--inspect` и рост `heapUsed`.
:::

::: details Что даёт strict mode?
Превращает тихие ошибки в исключения: присваивание необъявленной переменной, запись в read-only свойство. `this` в обычных функциях — `undefined`. Запрещает `with` и дубли параметров. В ESM и классах он включён всегда, так что в современном коде мы в нём живём по умолчанию.
:::

::: details Что выведет ['1', '2', '3'].map(parseInt) и почему?
`[1, NaN, NaN]`. `map` передаёт значение и индекс, получается `parseInt('1', 0)`, `parseInt('2', 1)`, `parseInt('3', 2)`. Основание 0 трактуется как 10, основание 1 невалидно, а цифры `3` нет в двоичной системе. Правильно: `.map(Number)` или `.map((s) => parseInt(s, 10))`.
:::

## Шпаргалка

- 7 примитивов + object; `typeof null === 'object'`, `typeof fn === 'function'`.
- Falsy: `false 0 -0 0n '' null undefined NaN`. `[]` и `{}` — truthy.
- `+` со строкой — конкатенация; `-*/` — всегда число. ToPrimitive: `Symbol.toPrimitive` → `valueOf`/`toString`.
- `null == undefined`, но `null == 0` — false; `null >= 0` — true.
- `var` — функция, `undefined` до присваивания; `let/const` — блок, TDZ.
- `for (let ...)` — новая привязка на итерацию; с `var` в таймерах будет последнее значение.
- `this`: new → call/apply/bind → obj.fn() → undefined. Стрелки лексические.
- `new B()` при `class B extends A`: поля B инициализируются после `super()`.
- `structuredClone` — глубокая копия; spread — поверхностная; `Object.freeze` — поверхностный.
- `defineProperty` по умолчанию: `writable/enumerable/configurable = false`.
- Мутируют: `push pop shift unshift splice sort reverse fill`. Иммутабельные аналоги: `toSorted toReversed toSpliced with`.
- Default в деструктуризации только для `undefined`. `??` — только `null/undefined`, `||` — любой falsy.
- `WeakMap` — ключи-объекты, слабые, не итерируется.
- ESM: статический, live bindings, top-level await. CJS: `require`, копия значения.
- `0.1 + 0.2 = 0.30000000000000004`; безопасные целые до `2^53 - 1`; BigInt не смешивается с number.
- JSON: `undefined`/функции/символы пропадают, `NaN` → `null`, `Date` → строка, BigInt и циклы → ошибка.
- Date: месяцы с 0, `'2024-01-01'` — UTC, `'2024-01-01T00:00'` — локальное.
- Утечки: таймеры, слушатели, кэши, глобалы, замыкания, detached DOM, подписки.

## Почитать

- [MDN: JavaScript Guide](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide)
- [learn.javascript.ru — Современный учебник JavaScript](https://learn.javascript.ru/)
- [MDN: Equality comparisons and sameness](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Equality_comparisons_and_sameness)
- [MDN: Inheritance and the prototype chain](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Inheritance_and_the_prototype_chain)
- [Node.js: Modules — ECMAScript modules](https://nodejs.org/api/esm.html)
- [Front-end interview handbook](https://github.com/yangshun/front-end-interview-handbook)
