# TypeScript

В вакансии TypeScript «во всех проектах», а NestJS без него вообще не существует: DI работает на метаданных типов. На собесе спросят про `any`/`unknown`/`never`, `type` vs `interface`, narrowing, `enum` и `tsconfig`. Продвинутые типы — в [следующей главе](/lang/typescript-advanced).

## Зачем TypeScript

TypeScript — надмножество (superset) JavaScript со **статической типизацией**: типы проверяются при компиляции и **полностью стираются** (type erasure) — в рантайме остаётся обычный JS.

- Ошибки ловятся до запуска: опечатка в поле, забытый `null`, неверный аргумент.
- Рефакторинг безопасен: переименовал поле в контракте — компилятор покажет все места.
- Типы — живая документация и автодополнение в IDE.
- Общий контракт между бэком и фронтом в монорепо.

::: warning Главный подводный камень
Типы не проверяют данные в рантайме. `const user = (await res.json()) as User` — это обещание компилятору, а не проверка. Внешние данные (HTTP-тело, сообщение из очереди, `JSON.parse`) валидируют отдельно: class-validator, zod. Подробнее — в [продвинутой главе](/lang/typescript-advanced).
:::

## Структурная типизация

TS сравнивает типы по **форме (structure)**, а не по имени — «утиная типизация» (duck typing) на этапе компиляции. В Java/C# **номинальная** типизация: совместимы только явно связанные через `extends`/`implements` типы.

```ts
interface Point {
  x: number;
  y: number;
}
class Vector {
  constructor(
    public x: number,
    public y: number,
  ) {}
}

const p: Point = new Vector(1, 2); // ок: форма совпадает, implements не нужен

const extra = { x: 1, y: 2, z: 3 };
const p2: Point = extra; // ок: лишние поля разрешены
const p3: Point = { x: 1, y: 2, z: 3 }; // ошибка! excess property check
```

::: details Почему p2 можно, а p3 нельзя?
**Проверка лишних свойств (excess property checking)** срабатывает только для **свежего объектного литерала** — там лишнее поле почти наверняка опечатка. Переменная `extra` уже не «свежая», и для неё работает обычная структурная совместимость.
:::

Минус структурной типизации: `type UserId = string` и `type ServerId = string` взаимозаменяемы. Решение — branded types, см. [продвинутую главу](/lang/typescript-advanced).

## Базовые типы

```ts
let s: string = 'a';
let n: number = 1;
let b: boolean = true;
let big: bigint = 1n;
let sym: symbol = Symbol();
let u: undefined = undefined;
let nl: null = null;

let list: number[] = [1, 2]; // то же, что Array с параметром number
let tuple: [string, number] = ['a', 1];
let named: [id: string, port?: number] = ['x']; // именованный кортеж с опциональным элементом
let ro: readonly string[] = ['a']; // нельзя push

let obj: { id: string; ip?: string | null } = { id: '1' };
let dict: Record<string, number> = {};
let fn: (a: number) => string = String;
```

**Вывод типов (type inference)**: аннотации нужны на границах (параметры функций, публичные API), внутри обычно выводится.

## any, unknown, never, void

| Тип       | Смысл                                  | Можно присвоить в него | Можно использовать без проверки |
| --------- | -------------------------------------- | ---------------------- | ------------------------------- |
| `any`     | «выключить проверку»                   | всё                    | да — и в этом опасность         |
| `unknown` | «что-то, пока не знаю что»             | всё                    | нет, сначала сузить             |
| `never`   | значения не бывает                     | ничего                 | — (присваивается во всё)        |
| `void`    | функция ничего полезного не возвращает | `undefined`            | —                               |

```ts
function parse(text: string): unknown {
  return JSON.parse(text);
}
const data = parse('{"id":1}');
data.id; // ошибка: data is unknown
if (typeof data === 'object' && data !== null && 'id' in data) {
  console.log(data.id); // ок после сужения
}

function fail(msg: string): never {
  throw new Error(msg); // never: функция не завершается нормально
}

try {
  /* ... */
} catch (e) {
  // при strict (useUnknownInCatchVariables) e: unknown
  if (e instanceof Error) console.log(e.message);
}
```

::: details Чем void отличается от undefined в типе колбэка?
Тип колбэка `() => void` разрешает передать функцию, которая что-то возвращает: результат просто игнорируется. Поэтому `[1, 2].forEach((x) => arr.push(x))` компилируется, хотя `push` возвращает число. А при объявлении функции `function f(): void { return 1; }` — ошибка.
:::

## Литеральные типы, union и intersection

**Литеральный тип (literal type)** — конкретное значение как тип: `'running'`, `42`, `true`.

```ts
let a = 'running'; // string (let можно переприсвоить — тип расширяется, widening)
const b = 'running'; // 'running'

type Role = 'customer' | 'support'; // union: одно из
type Timestamped = { createdAt: string };
type ServerRow = { id: string } & Timestamped; // intersection: всё сразу

type Impossible = string & number; // never
```

На union можно вызывать только то, что есть у **всех** членов; чтобы использовать специфичное — сужение (narrowing).

## type vs interface

|                                                    | `interface`         | `type`                       |
| -------------------------------------------------- | ------------------- | ---------------------------- |
| Объекты                                            | да                  | да                           |
| Union, кортежи, примитивы, mapped/conditional типы | нет                 | да                           |
| Расширение                                         | `extends`           | `&` (intersection)           |
| **Declaration merging**                            | да                  | нет (повторное имя — ошибка) |
| `implements` в классе                              | да                  | да (если тип объектный)      |
| Ошибки при конфликте полей                         | сразу при `extends` | молча даёт `never` в поле    |
| Отображение в подсказках                           | по имени            | часто развёрнуто             |

**Declaration merging** — несколько объявлений `interface` с одним именем сливаются. Так расширяют чужие типы (module augmentation):

```ts
// расширяем Request в Express, чтобы guard мог положить туда user
declare module 'express' {
  interface Request {
    user?: { sub: string; role: 'customer' | 'support' };
  }
}

interface Window {
  analytics: unknown;
} // глобальное расширение
```

::: tip Как сказать на собесе
«Для форм объектов и публичных контрактов — `interface`: понятные ошибки при расширении и можно дополнить через merging. Для union, кортежей и вычисляемых типов — `type`. В одном проекте держусь одного стиля». В MiniCloud контракты — `interface`, а статусы и роли — `type`.
:::

## Narrowing (сужение типов)

Компилятор отслеживает проверки в потоке управления (control flow analysis) и сужает union внутри веток.

```ts
function format(x: string | number | Date | null) {
  if (x === null) return '-'; // равенство
  if (typeof x === 'string') return x.trim(); // typeof
  if (x instanceof Date) return x.toISOString(); // instanceof
  return x.toFixed(2); // осталось number
}

type Cat = { meow(): void };
type Dog = { bark(): void };
function speak(a: Cat | Dog) {
  if ('meow' in a)
    a.meow(); // in
  else a.bark();
}
```

### Type predicates и assertion functions

```ts
function isServer(x: unknown): x is Server {
  return typeof x === 'object' && x !== null && 'id' in x && 'status' in x;
}
const items: unknown[] = [];
const servers = items.filter(isServer); // Server[]

function assertDefined<T>(value: T, msg: string): asserts value is NonNullable<T> {
  if (value == null) throw new Error(msg);
}
const ip: string | null = getIp();
assertDefined(ip, 'no ip');
ip.split('.'); // ip: string после вызова
```

Предикат `x is T` — **обещание**, компилятор не проверяет его тело. Неправильный предикат — дыра в типизации.

С TS 5.5 компилятор сам выводит предикат для простых функций: `items.filter((x) => x !== null)` возвращает массив без `null`.

### Discriminated unions и exhaustive check

**Размеченное объединение (discriminated union)** — union объектов с общим полем-литералом (дискриминантом). `switch` по нему сужает весь объект.

```ts
type Command =
  | { type: 'provision'; serverId: string; planId: string }
  | { type: 'start' | 'stop'; serverId: string }
  | { type: 'resize'; serverId: string; cpu: number };

function handle(cmd: Command): string {
  switch (cmd.type) {
    case 'provision':
      return `plan ${cmd.planId}`; // cmd сужен, planId доступен
    case 'start':
    case 'stop':
      return cmd.type;
    case 'resize':
      return `cpu ${cmd.cpu}`;
    default: {
      const unreachable: never = cmd; // exhaustive check
      throw new Error(`Unknown command ${JSON.stringify(unreachable)}`);
    }
  }
}
```

Добавишь в union `{ type: 'reboot' }` — `default` перестанет компилироваться: `cmd` уже не `never`. Компилятор сам найдёт все места, которые нужно обновить.

## Функции и перегрузки

```ts
function greet(name: string, greeting = 'Hi', ...tags: string[]): string {
  return `${greeting}, ${name}`;
}
type Handler = (event: MessageEvent) => void; // тип функции
interface Callable {
  (x: number): string;
  label: string;
} // call signature + свойства

function first<T>(arr: readonly T[]): T | undefined {
  return arr[0];
}

function onEvent(this: HTMLElement, e: Event) {
  this.id;
} // явный тип this
```

**Перегрузки (overloads)** — несколько сигнатур и одна реализация. Реализация снаружи не видна.

```ts
function toDate(value: string): Date;
function toDate(value: number): Date;
function toDate(value: null): null;
function toDate(value: string | number | null): Date | null {
  return value === null ? null : new Date(value);
}
const d = toDate('2024-01-01'); // Date, без | null
```

Перегрузки нужны, когда тип результата зависит от типа аргумента. Если зависимости нет — хватит union в параметре.

## Классы в TS

```ts
interface Repository<T> {
  findById(id: string): Promise<T | null>;
}

abstract class BaseService {
  protected abstract readonly name: string;
  log(msg: string) {
    console.log(`[${this.name}] ${msg}`);
  }
}

class ServersService extends BaseService implements Repository<Server> {
  protected readonly name = 'servers';
  static readonly MAX = 10;

  constructor(
    private readonly repo: Repository<Server>, // parameter property: поле + присваивание
    public readonly region = 'ru-1',
  ) {
    super();
  }

  override log(msg: string) {
    super.log(msg.toUpperCase());
  }

  findById(id: string) {
    return this.repo.findById(id);
  }
}
```

| Модификатор             | Доступ                                               |
| ----------------------- | ---------------------------------------------------- |
| `public` (по умолчанию) | везде                                                |
| `protected`             | класс и наследники                                   |
| `private`               | только класс — **только на этапе компиляции**        |
| `#field` (JS)           | только класс — **в рантайме тоже**                   |
| `readonly`              | присвоить можно только в объявлении или конструкторе |

- `abstract` класс нельзя инстанцировать, абстрактные члены обязаны реализовать наследники.
- `implements` только **проверяет** форму, ничего не наследует.
- `override` (с `noImplicitOverride`) защищает от опечатки в имени переопределяемого метода.

## enum vs union литералов vs as const

```ts
enum Status {
  Running,
  Stopped,
} // числовой: Running = 0
console.log(Status[0]); // 'Running' — reverse mapping

enum Role {
  Customer = 'customer',
  Support = 'support',
} // строковый

type StatusU = 'running' | 'stopped'; // union литералов: ничего не эмитит

const ROLES = ['customer', 'support'] as const;
type RoleT = (typeof ROLES)[number]; // 'customer' | 'support' + массив в рантайме
```

Почему `enum` спорный:

- Это **не только тип**: генерирует JS-объект (IIFE) — ломает принцип «TS = JS + типы». Не поддерживается режимами type stripping (`--experimental-strip-types` в Node, `erasableSyntaxOnly`).
- Числовые enum: reverse mapping, раньше в них можно было присвоить любое число.
- Строковые enum **номинальны**: `'customer'` нельзя передать туда, где ждут `Role`, нужно `Role.Customer` — неудобно с данными из JSON.
- `const enum` инлайнится, но ломается с `isolatedModules` и при публикации библиотек.

`as const` делает выражение максимально узким и `readonly`: литеральные типы вместо `string`, `readonly` кортеж вместо массива. Вместе с `typeof X[number]` даёт и тип, и массив значений для рантайма (для `select`, Swagger `enum`, валидации).

::: details Что выведет tsc: const a = ['x', 'y']; const b = ['x', 'y'] as const;
`a: string[]`, `b: readonly ['x', 'y']`. А `typeof b[number]` — это `'x' | 'y'`.
:::

## Generics — база

**Обобщённый тип (generic)** — тип с параметром. Позволяет сохранить связь между входом и выходом без `any`.

```ts
function identity<T>(value: T): T {
  return value;
}
identity(42); // T выведен из аргумента, явно писать identity<number> не нужно

interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

function getProp<T, K extends keyof T>(obj: T, key: K): T[K] {
  return obj[key];
}
getProp({ id: '1', cpu: 2 }, 'cpu'); // number
getProp({ id: '1' }, 'nope'); // ошибка

function withDefault<T = string>(x?: T) {
  return x;
} // параметр по умолчанию

function longest<T extends { length: number }>(a: T, b: T): T {
  return a.length >= b.length ? a : b; // ограничение (constraint)
}
```

Подробно про вывод, `infer` и conditional types — в [продвинутой главе](/lang/typescript-advanced).

## Модули и import type

```ts
import type { Server } from '@minicloud/contracts'; // исчезнет после компиляции
import { API_PREFIX, type ApiError } from '@minicloud/contracts'; // inline type-модификатор
export type { Server };
```

`import type` гарантирует, что импорт будет **стёрт**: не потянет модуль в бандл, не создаст циклических зависимостей в рантайме и обязателен для «чистых» типов при `isolatedModules`/`verbatimModuleSyntax` (компилятор, который видит один файл, иначе не знает, тип это или значение).

## tsconfig

### strict

`"strict": true` включает семейство флагов (и будущие тоже):

| Флаг                           | Что делает                                              |
| ------------------------------ | ------------------------------------------------------- |
| `noImplicitAny`                | запрещает неявный `any` в параметрах                    |
| `strictNullChecks`             | `null`/`undefined` — отдельные типы, а не часть каждого |
| `strictFunctionTypes`          | контравариантная проверка параметров функций            |
| `strictBindCallApply`          | типизирует `bind/call/apply`                            |
| `strictPropertyInitialization` | поля класса должны инициализироваться в конструкторе    |
| `noImplicitThis`               | `this` с неявным `any` — ошибка                         |
| `useUnknownInCatchVariables`   | `catch (e)` — `unknown`, а не `any`                     |
| `alwaysStrict`                 | `'use strict'` в каждом файле                           |

### Другие важные опции

| Опция                                             | Зачем                                                                                                      |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `noUncheckedIndexedAccess`                        | `arr[i]` и `record[key]` имеют тип `T \| undefined` — ловит выход за границы                               |
| `target`                                          | до какой версии ES понижать синтаксис                                                                      |
| `lib`                                             | какие встроенные API считать существующими (`DOM` для фронта)                                              |
| `module`                                          | формат выходных модулей: `CommonJS`, `ESNext`, `NodeNext`                                                  |
| `moduleResolution`                                | как искать модули: `Node10` (старый), `NodeNext` (учитывает `exports` и ESM), `Bundler` (для Vite/esbuild) |
| `paths` + `baseUrl`                               | алиасы `@/` → `src/` (только для типов! бандлер/рантайм должен знать о них отдельно)                       |
| `isolatedModules`                                 | гарантирует, что каждый файл компилируется отдельно (нужно для esbuild/swc/Vite)                           |
| `declaration`                                     | генерировать `.d.ts` — нужно библиотекам                                                                   |
| `noEmit`                                          | только проверка типов, сборку делает другой инструмент                                                     |
| `experimentalDecorators`, `emitDecoratorMetadata` | legacy-декораторы и метаданные типов — для NestJS и TypeORM                                                |
| `skipLibCheck`                                    | не проверять `.d.ts` в `node_modules` — ускоряет сборку                                                    |

```ts
// с noUncheckedIndexedAccess
const headers: Record<string, string> = {};
headers['x-attempt'].toUpperCase(); // ошибка: возможно undefined
const first = ['a'][0]; // string | undefined
```

## .d.ts и DefinitelyTyped

**Файл объявлений (declaration file)** `.d.ts` содержит только типы для JS-кода. Откуда берутся типы библиотеки:

1. Встроены в пакет (поле `types`/`exports.types` в его package.json).
2. **DefinitelyTyped** — пакеты `@types/xxx` (`@types/node`, `@types/amqplib`).
3. Пишешь сам: `declare module 'legacy-lib' { export function run(): void; }`.

```ts
// global.d.ts
declare global {
  interface ImportMetaEnv {
    readonly VITE_API_URL: string;
  }
}
export {};
```

`declare` описывает то, что существует в рантайме, но компилятору неизвестно.

## Декораторы

**Декоратор (decorator)** — функция, которая применяется к классу, методу, полю, аксессору (и в legacy — параметру) и может дополнить или подменить его.

### Legacy: experimentalDecorators + emitDecoratorMetadata

На них живут NestJS, TypeORM, class-validator. С `emitDecoratorMetadata` компилятор записывает типы в метаданные через `reflect-metadata`: `design:type`, `design:paramtypes`, `design:returntype`.

```ts
@Injectable()
export class ServerCommandConsumer {
  constructor(
    private readonly rabbit: RabbitService,
    private readonly handler: ServerCommandHandler,
  ) {}
}
// компилятор эмитит примерно:
// __metadata('design:paramtypes', [RabbitService, ServerCommandHandler])
// Nest читает этот массив и знает, что внедрить — DI без явных токенов
```

::: warning Подводный камень
Метаданные знают только **рантайм-значение** типа. Интерфейс или generic стираются: для `Repository<ServerEntity>` в метаданных будет просто `Repository`. Поэтому в TypeORM нужен `@InjectRepository(ServerEntity)`, а для интерфейсов в Nest — строковые/символьные токены и `@Inject(TOKEN)`. И по той же причине нельзя импортировать класс зависимости через `import type`: в рантайме его не будет.
:::

### TC39-декораторы (стандарт, TS 5.0+)

Включены по умолчанию, если **нет** `experimentalDecorators`. Сигнатура другая: `(value, context)`, где `context` содержит `kind`, `name`, `addInitializer`. **Нет декораторов параметров** и нет `emitDecoratorMetadata` — поэтому Nest пока на legacy.

```ts
function logged<This, A extends unknown[], R>(
  target: (this: This, ...args: A) => R,
  context: ClassMethodDecoratorContext<This>,
) {
  return function (this: This, ...args: A): R {
    console.log(`call ${String(context.name)}`);
    return target.call(this, ...args);
  };
}

class Api {
  @logged
  ping() {
    return 'pong';
  }
}
```

## satisfies

`expr satisfies T` проверяет, что выражение подходит под `T`, но **сохраняет выведенный (более узкий) тип**. Аннотация `: T` наоборот расширяет тип до `T`.

```ts
type Route = { path: string; method: 'GET' | 'POST' };

const a: Record<string, Route> = { list: { path: '/servers', method: 'GET' } };
a.list; // Route, а a.nope тоже компилируется — ключи потеряны

const b = { list: { path: '/servers', method: 'GET' } } satisfies Record<string, Route>;
b.list.method; // 'GET'
b.nope; // ошибка: ключи сохранились
```

## В MiniCloud

- [server-status.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/server-status.ts) — образцовая связка `as const` + индексный доступ: `SERVER_STATUSES = [...] as const` и `type ServerStatus = (typeof SERVER_STATUSES)[number]`. Один источник правды даёт и тип, и массив (его использует Swagger `@ApiProperty({ enum: SERVER_STATUSES })` и zod `z.enum(SERVER_STATUSES)`). Машина состояний `SERVER_TRANSITIONS: Readonly<Record<ServerStatus, readonly ServerStatus[]>>` — `Record` по union **требует** все ключи: добавил статус и забыл переходы — ошибка компиляции. `InvalidStatusTransitionError` использует parameter properties `readonly from`, `readonly to`.
- [user.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/user.ts) и [api.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/api.ts) — тот же приём для ролей; `JwtPayload.role: User['role']` (indexed access) и литеральный union `type: 'access' | 'refresh'`; `Page<T>` — generic-интерфейс пагинации; `HealthResponse.status: 'ok' | 'degraded'`.
- [messaging.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/messaging.ts) — `EXCHANGES`, `QUEUES`, `ROUTING_KEYS` как `as const` объекты вместо enum: значения — литералы, ничего лишнего в рантайме. `ServerCommandType` — union литералов.
- [server.dto.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/dto/server.dto.ts) — `class CreateServerDto implements CreateServerRequest`, `class ServerDto implements Server`: DTO бэка структурно проверяются против общего контракта.
- [auth.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/auth/auth.service.ts) — `{ ...base, type: 'access' } satisfies JwtPayload`: проверка формы payload токена без потери узкого типа.
- [server-command.handler.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.handler.ts) — `@InjectRepository(ServerEntity)` прямо иллюстрирует стирание generic в метаданных декораторов; также `Record<Exclude<ServerCommandType, 'provision'>, ...>` и `Pick<ServerCommandMessage, 'type'>`.
- tsconfig: общий [tsconfig.base.json](https://github.com/ScobarDen/minicloud/blob/main/tsconfig.base.json) — `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `isolatedModules`, `declaration`. [apps/api/tsconfig.json](https://github.com/ScobarDen/minicloud/blob/main/apps/api/tsconfig.json) переопределяет под Nest: `module: CommonJS`, `experimentalDecorators`, `emitDecoratorMetadata`, `strictPropertyInitialization: false` (поля DTO и сущностей заполняют class-transformer и TypeORM, а не конструктор) и `isolatedModules: false`. Фронтенды — `moduleResolution: Bundler`, `noEmit`, `lib` с `DOM`.
- Повсюду `import { ..., type ApiError } from '@minicloud/contracts'` — inline `type`-импорты.

::: tip Как рассказать
«Статусы у нас не enum, а `as const`-массив: из него выводится union-тип, и тот же массив идёт в Swagger, в zod-схему фронта и в тест машины состояний. Переходы — `Record` по этому union, так что новый статус без переходов просто не скомпилируется».
:::

Discriminated unions в контрактах сейчас нет: `ServerCommandMessage` один на все типы команд. Если появится команда с собственными полями (например, `resize` с `cpu`), правильнее сделать union по `type` с exhaustive-check в обработчике воркера.

## Вопросы на собеседовании

::: details Что такое структурная типизация?
Совместимость типов определяется формой, а не именем или явным наследованием. Объект с полями `x` и `y` подходит под любой интерфейс с этими полями. Исключение — свежие объектные литералы: для них работает проверка лишних свойств. Минус — разные по смыслу типы одной формы взаимозаменяемы, это лечат branded types.
:::

::: details Чем any отличается от unknown?
Оба принимают любое значение. `any` выключает проверку целиком и «заражает» всё, к чему прикасается. `unknown` требует сузить тип перед использованием — через `typeof`, `instanceof` или валидацию. Для внешних данных всегда `unknown`.
:::

::: details Что такое never и где он нужен?
Тип без значений: результат функции, которая всегда бросает или зацикливается, пустое пересечение `string & number`, оставшийся вариант после исчерпывающего сужения. Практически — exhaustive check в `switch` по discriminated union и фильтрация в conditional types (`Exclude` возвращает `never` для выкинутых членов).
:::

::: details Когда type, а когда interface?
`interface` — для объектов и контрактов: расширяется через `extends`, даёт понятные ошибки, поддерживает declaration merging (нужно для расширения типов библиотек). `type` — для union, кортежей, mapped и conditional типов. По объектам они почти взаимозаменяемы, главное — последовательность в проекте.
:::

::: details Что такое declaration merging?
Несколько объявлений `interface` (или `namespace`) с одним именем объединяются в одно. Так через `declare module` дополняют чужие типы: например, добавляют поле `user` в `Request` Express или переменные окружения в `ImportMetaEnv`. С `type` так нельзя.
:::

::: details Какие способы narrowing знаешь?
`typeof`, `instanceof`, `in`, сравнение с литералом или `null`, проверка дискриминанта, truthiness, пользовательские предикаты `x is T` и assertion-функции `asserts x is T`. Компилятор отслеживает их через control flow analysis.
:::

::: details Что такое discriminated union и exhaustive check?
Union объектов с общим полем-литералом, например `type`. Проверка этого поля сужает весь объект. Exhaustive check — в `default` присваиваем значение переменной типа `never`: если кто-то добавит вариант и не обработает его, код перестанет компилироваться.
:::

::: details Почему enum считают спорным и что вместо него?
Enum — не просто тип: он генерирует JS-объект, не поддерживается режимами type stripping, у числовых есть reverse mapping и слабая типобезопасность, строковые номинальны и неудобны с JSON. Вместо — union литералов или `as const`-объект/массив с выводом типа через `typeof`. Это ноль рантайм-кода сверх самих значений.
:::

::: details Что делает as const?
Делает выражение максимально узким: литеральные типы вместо `string`/`number`, все свойства и массивы `readonly`, массив становится кортежем. Вместе с `typeof ARR[number]` даёт union-тип из значений массива.
:::

::: details Чем satisfies отличается от аннотации типа и от as?
Аннотация `: T` проверяет и расширяет тип переменной до `T`. `as T` — утверждение без проверки совместимости по существу, может соврать. `satisfies T` проверяет, что значение подходит под `T`, но оставляет выведенный узкий тип — ключи и литералы сохраняются.
:::

::: details Что включает strict?
`noImplicitAny`, `strictNullChecks`, `strictFunctionTypes`, `strictBindCallApply`, `strictPropertyInitialization`, `noImplicitThis`, `useUnknownInCatchVariables`, `alwaysStrict`. Новые strict-флаги будущих версий тоже включатся автоматически. Плюс я всегда добавляю `noUncheckedIndexedAccess`.
:::

::: details Как NestJS понимает, что внедрить в конструктор?
Через legacy-декораторы и `emitDecoratorMetadata`: компилятор записывает типы параметров конструктора в метаданные `design:paramtypes`, а `@Injectable()` заставляет их сгенерировать. Nest читает массив классов и достаёт экземпляры из контейнера. Интерфейсы и generic стираются, поэтому для них нужны токены и `@Inject`, а для репозиториев TypeORM — `@InjectRepository(Entity)`.
:::

::: details Чем TC39-декораторы отличаются от legacy?
Стандартные декораторы получают `(value, context)` и работают без флага с TS 5.0; у них нет декораторов параметров и автоматических метаданных типов. Legacy — старое предложение с другой сигнатурой `(target, key, descriptor)`, параметрами и `emitDecoratorMetadata`. Nest, TypeORM и class-validator пока на legacy.
:::

::: details Чем private в TS отличается от #private?
`private` проверяется только компилятором и стирается — в рантайме поле обычное, доступно через `obj['field']` и видно в `JSON.stringify`. `#field` — настоящая приватность JS, недоступна снаружи даже в рантайме.
:::

::: details Зачем нужен import type?
Гарантирует, что импорт исчезнет после компиляции: модуль не попадёт в бандл и не создаст рантайм-цикл. С `isolatedModules` и `verbatimModuleSyntax` это обязательно для типов, потому что однофайловый транспилятор (esbuild, swc) не знает, тип это или значение.
:::

::: details Что такое .d.ts и откуда берутся типы для библиотек?
Файл только с объявлениями типов для JS-кода. Типы либо идут в пакете, либо ставятся из DefinitelyTyped как `@types/xxx`, либо пишутся вручную через `declare module`. `declaration: true` в tsconfig генерирует `.d.ts` для своей библиотеки — так собирается наш пакет контрактов.
:::

::: details Когда нужны перегрузки функций?
Когда тип результата зависит от типа аргументов и это нельзя выразить одним generic: например, `null` на входе даёт `null` на выходе, а строка — `Date`. Перегрузки — это набор публичных сигнатур, а реализация с общей сигнатурой снаружи не видна.
:::

## Шпаргалка

- TS = JS + типы; типы стираются, рантайм-проверки — отдельно.
- Структурная типизация; excess property check только для свежих литералов.
- `any` выключает проверки, `unknown` требует сужения, `never` — нет значений, `void` — результат игнорируется.
- `let x = 'a'` → `string`, `const x = 'a'` → `'a'`.
- `interface`: объекты, `extends`, merging. `type`: union, кортежи, вычисляемые типы.
- Narrowing: `typeof`, `instanceof`, `in`, `===`, дискриминант, `x is T`, `asserts x is T`.
- Exhaustive: `const _: never = x` в `default`.
- `enum` эмитит код; лучше `as const` + `(typeof ARR)[number]`.
- `satisfies` — проверить, не расширяя тип.
- `private` — только компиляция; `#x` — и рантайм.
- `strict` + `noUncheckedIndexedAccess` + `noImplicitOverride`.
- `moduleResolution`: `NodeNext` для Node ESM, `Bundler` для Vite, `Node10` — legacy CJS.
- `import type` — стирается гарантированно.
- Nest DI = `experimentalDecorators` + `emitDecoratorMetadata` + `design:paramtypes`; generic стирается → `@InjectRepository`.

## Почитать

- [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- [TSConfig Reference](https://www.typescriptlang.org/tsconfig/)
- [TypeScript: Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
- [TypeScript: Decorators](https://www.typescriptlang.org/docs/handbook/decorators.html)
- [NestJS: Providers](https://docs.nestjs.com/providers)
- [roadmap.sh: TypeScript](https://roadmap.sh/typescript)
