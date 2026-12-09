# TypeScript: продвинутые типы

На Middle/Senior дают задачи вида «реализуй `Pick` сам», «почему тут `boolean`, а не `true`», «как не перепутать `userId` и `serverId`». А в fullstack-монорепо продвинутые типы решают главную задачу — один контракт между бэком и фронтом без расхождений. База — в [главе про TypeScript](/lang/typescript).

## Generics глубже

### Вывод (inference) и ограничения

TS выводит параметры типа из аргументов. Ограничение `extends` сужает допустимое и даёт доступ к свойствам.

```ts
function pluck<T, K extends keyof T>(items: readonly T[], key: K): T[K][] {
  return items.map((item) => item[key]);
}
const servers = [
  { id: 's1', cpu: 2 },
  { id: 's2', cpu: 4 },
];
pluck(servers, 'cpu'); // number[]
pluck(servers, 'ram'); // ошибка: 'ram' не keyof

function groupBy<T, K extends PropertyKey>(items: T[], by: (x: T) => K): Record<K, T[]> {
  const out = {} as Record<K, T[]>;
  for (const item of items) (out[by(item)] ??= []).push(item);
  return out;
}
```

### const type parameters и NoInfer

```ts
function routes<const T extends readonly string[]>(paths: T): T {
  return paths;
}
const r = routes(['/servers', '/plans']); // readonly ['/servers', '/plans'], без as const у вызова

function setStatus<S extends string>(allowed: S[], value: NoInfer<S>) {}
setStatus(['running', 'stopped'], 'deleted'); // ошибка: S выводится только из первого аргумента
```

`const T` (TS 5.0) — вывод как с `as const`. `NoInfer` (TS 5.4) — запрещает выводить тип из этой позиции.

### Generic по фабрике — тип из реализации

```ts
export function createApiClient(options: ApiClientOptions = {}) {
  /* ... */ return { servers: {/* ... */} };
}
export type ApiClient = ReturnType<typeof createApiClient>;
```

Тип не пишется руками, а **выводится из реализации** — так сделано в MiniCloud. Добавил метод — тип обновился.

## keyof, typeof, indexed access

```ts
const ROUTING_KEYS = {
  provision: 'server.provision',
  start: 'server.start',
  stop: 'server.stop',
  delete: 'server.delete',
  status: 'server.status',
} as const;

type Keys = keyof typeof ROUTING_KEYS; // 'provision' | 'start' | 'stop' | 'delete' | 'status'
type Values = (typeof ROUTING_KEYS)[Keys]; // 'server.provision' | ... | 'server.status'
type CommandKey = (typeof ROUTING_KEYS)[ServerCommandType]; // индекс union-ом → union значений
type Role = User['role']; // indexed access по полю
type Item = Page<Server>['items'][number]; // элемент массива: Server
```

- `typeof` в позиции типа — тип **значения** (переменной, функции).
- `keyof T` — union ключей.
- `T[K]` — тип свойства; `K` может быть union, тогда результат — union.
- `T[number]` — тип элемента массива/кортежа.

::: details Что получится?

```ts
type A = keyof { a: 1; b: 2 };
type B = keyof Record<string, number>;
type C = [1, 2, 3]['length'];
type D = { a: string } & { a: number };
type E = keyof (string | number)[];
```

`'a' | 'b'`; `string | number` (у строкового индекса допустимы и числовые ключи); `3`; `{ a: never }` (поле стало `never`); `number | 'length' | 'push' | ...` — индексы и все методы массива.
:::

## Mapped types

**Сопоставленный тип (mapped type)** — проход по ключам с преобразованием: `{ [K in keyof T]: ... }`.

```ts
type Flags<T> = { [K in keyof T]: boolean };

type Mutable<T> = { -readonly [K in keyof T]: T[K] }; // снять readonly
type Concrete<T> = { [K in keyof T]-?: T[K] }; // снять ?

// key remapping через as (TS 4.1)
type Getters<T> = {
  [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K];
};
type ServerGetters = Getters<Pick<Server, 'name' | 'ip'>>;
// { getName: () => string; getIp: () => string | null }

// фильтрация ключей: as never удаляет ключ
type PickByValue<T, V> = { [K in keyof T as T[K] extends V ? K : never]: T[K] };
type NullableFields = PickByValue<Server, null>; // {} — почему, см. ниже
```

::: details Почему PickByValue с V = null не найдёт поле ip?
`T[K] extends V` проверяет, что **весь** тип поля входит в `V`. У `ip` тип `string | null`, а это не подтип `null`. Нужна обратная проверка: `null extends T[K] ? K : never` — «поле допускает `null`».
:::

Модификаторы: `+readonly`/`-readonly`, `+?`/`-?` (плюс — по умолчанию). Mapped type по `keyof T` называется **гомоморфным (homomorphic)**: он сохраняет модификаторы исходных полей и для массивов/кортежей возвращает массив/кортеж.

## Conditional types и infer

```ts
type IsString<T> = T extends string ? true : false;

type ElementType<T> = T extends readonly (infer U)[] ? U : T;
type UnwrapPromise<T> = T extends Promise<infer U> ? U : T;
type FirstArg<F> = F extends (first: infer A, ...rest: any[]) => any ? A : never;

type X = ElementType<Server[]>; // Server
type Y = FirstArg<(id: string, n: number) => void>; // string

// infer с ограничением (TS 4.7)
type NumericString<T> = T extends `${infer N extends number}` ? N : never;
type P = NumericString<'5672'>; // 5672
```

`infer U` — «объяви переменную типа и выведи её из этого места». Доступна только в ветке `true`.

### Distributive conditional types

Если проверяемый тип — **голый параметр** (`T extends ...`), а в него передали union, условие применяется **к каждому члену отдельно** и результаты объединяются.

```ts
type ToArray<T> = T extends unknown ? T[] : never;
type A = ToArray<string | number>; // string[] | number[]

type ToArrayND<T> = [T] extends [unknown] ? T[] : never; // обёртка отключает дистрибутивность
type B = ToArrayND<string | number>; // (string | number)[]
```

::: details Что получится?

```ts
type IsString<T> = T extends string ? true : false;
type R1 = IsString<string | number>;

type IsNever<T> = T extends never ? true : false;
type R2 = IsNever<never>;

type IsNeverFixed<T> = [T] extends [never] ? true : false;
type R3 = IsNeverFixed<never>;
```

`R1 = boolean` — дистрибутивность: `true | false`. `R2 = never` — `never` это пустой union, распределять нечего, результат пустой. `R3 = true`.
:::

На дистрибутивности построены `Exclude` и `Extract`.

## Template literal types

```ts
type Method = 'GET' | 'POST';
type Path = '/servers' | '/plans';
type Endpoint = `${Method} ${Path}`; // 4 комбинации — декартово произведение

type CommandRoutingKey = `server.${ServerCommandType}`;
// 'server.provision' | 'server.start' | 'server.stop' | 'server.delete'

type Handlers = { [K in ServerStatus as `on${Capitalize<K>}`]?: () => void };
// { onPending?, onProvisioning?, onRunning?, ... }

type Param<S> = S extends `${string}:${infer P}/${infer Rest}`
  ? P | Param<`/${Rest}`>
  : S extends `${string}:${infer P}`
    ? P
    : never;
type Ps = Param<'/servers/:id/events/:eventId'>; // 'id' | 'eventId'
```

Встроенные строковые утилиты: `Uppercase`, `Lowercase`, `Capitalize`, `Uncapitalize`.

## Utility types

| Тип               | Что делает                            | Пример                                                     |
| ----------------- | ------------------------------------- | ---------------------------------------------------------- |
| `Partial<T>`      | все поля опциональны                  | патч-объект для update                                     |
| `Required<T>`     | все поля обязательны                  | конфиг после применения дефолтов                           |
| `Readonly<T>`     | все поля `readonly`                   | иммутабельный стейт                                        |
| `Pick<T, K>`      | оставить ключи `K`                    | `Pick<Server, 'id' \| 'status'>`                           |
| `Omit<T, K>`      | убрать ключи `K`                      | `Omit<UserEntity, 'passwordHash'>`                         |
| `Record<K, V>`    | объект с ключами `K` и значениями `V` | `Record<ServerStatus, string>`                             |
| `Exclude<U, E>`   | выкинуть из union                     | `Exclude<ServerCommandType, 'provision'>`                  |
| `Extract<U, E>`   | оставить в union                      | `Extract<ServerStatus, 'running' \| 'stopped'>`            |
| `NonNullable<T>`  | убрать `null`/`undefined`             | `NonNullable<Server['ip']>` = `string`                     |
| `ReturnType<F>`   | тип результата функции                | `ReturnType<typeof createApiClient>`                       |
| `Parameters<F>`   | кортеж параметров                     | `Parameters<typeof fetch>[1]` = `RequestInit \| undefined` |
| `Awaited<T>`      | рекурсивно развернуть промис          | `Awaited<ReturnType<typeof api.servers.get>>` = `Server`   |
| `InstanceType<C>` | тип экземпляра класса                 | `InstanceType<typeof ServerDto>`                           |

::: warning Подводный камень Omit
`Omit` **не проверяет**, что ключ существует (`K extends keyof any`), — опечатка в имени ключа пройдёт молча. И `Omit` на union работает не дистрибутивно: схлопывает члены в общие поля. Для union нужен свой `DistributiveOmit<T, K> = T extends unknown ? Omit<T, K> : never`.
:::

### Реализуй сам (классика собеса)

```ts
type MyPartial<T> = { [K in keyof T]?: T[K] };
type MyRequired<T> = { [K in keyof T]-?: T[K] };
type MyReadonly<T> = { readonly [K in keyof T]: T[K] };
type MyPick<T, K extends keyof T> = { [P in K]: T[P] };
type MyRecord<K extends PropertyKey, V> = { [P in K]: V };

type MyExclude<T, U> = T extends U ? never : T; // дистрибутивность делает всю работу
type MyExtract<T, U> = T extends U ? T : never;
type MyOmit<T, K extends PropertyKey> = MyPick<T, MyExclude<keyof T, K>>;
type MyNonNullable<T> = T & {}; // {} — «любое, кроме null/undefined»

type MyReturnType<F extends (...args: any) => any> = F extends (...args: any) => infer R
  ? R
  : never;
type MyParameters<F extends (...args: any) => any> = F extends (...args: infer P) => any
  ? P
  : never;
type MyAwaited<T> = T extends PromiseLike<infer U> ? MyAwaited<U> : T;
type MyInstanceType<C extends abstract new (...args: any) => any> = C extends abstract new (
  ...args: any
) => infer I
  ? I
  : never;
```

::: tip Как рассказывать решение
Проговаривай механизмы: «`Pick` — mapped type по подмножеству ключей, поэтому `K` ограничен `keyof T`. `Exclude` — дистрибутивный conditional type: для каждого члена union возвращаю `never` или его самого, а `never` из union исчезает. `Omit` — это `Pick` по `Exclude` ключей».
:::

## Branded (nominal) types

Структурная типизация не отличает `UserId` от `ServerId`, если оба `string`. **Брендирование** добавляет фантомное поле, которого нет в рантайме:

```ts
declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

type UserId = Brand<string, 'UserId'>;
type ServerId = Brand<string, 'ServerId'>;

const asServerId = (id: string) => id as ServerId; // единственное место с as — после проверки

function stopServer(id: ServerId) {}
const userId = 'u1' as UserId;
stopServer(userId); // ошибка: UserId не ServerId
stopServer('s1'); // ошибка: обычная строка не подходит
stopServer(asServerId('s1')); // ок
```

Применения: идентификаторы, «проверенные» значения (`Email`, `PositiveInt`, `SanitizedHtml`), единицы измерения (`Cents` vs `Rubles`). zod умеет это через `.brand()`.

## Variance кратко

**Вариантность (variance)** — как подтипы аргумента типа влияют на подтипы обобщённого типа. Пусть `Dog` — подтип `Animal`.

| Вид                                 | Смысл                           | Где в TS                                                               |
| ----------------------------------- | ------------------------------- | ---------------------------------------------------------------------- |
| Ковариантность (covariance)         | `Box<Dog>` подтип `Box<Animal>` | возвращаемые значения, readonly-данные, массивы                        |
| Контравариантность (contravariance) | `Fn<Animal>` подтип `Fn<Dog>`   | параметры функций при `strictFunctionTypes`                            |
| Бивариантность (bivariance)         | в обе стороны                   | параметры **методов** (`method(x: T): void`) — дыра ради совместимости |
| Инвариантность (invariance)         | только тот же тип               | изменяемые контейнеры в строгих языках                                 |

```ts
interface Animal {
  name: string;
}
interface Dog extends Animal {
  bark(): void;
}

let handleAnimal = (a: Animal) => {};
let handleDog = (d: Dog) => d.bark();

let f1: (d: Dog) => void = handleAnimal; // ок: умеет больше, чем нужно
let f2: (a: Animal) => void = handleDog; // ошибка: кошку он не облает

const dogs: Dog[] = [];
const animals: Animal[] = dogs; // ок (ковариантность массивов)
animals.push({ name: 'cat' }); // компилируется, но теперь в dogs кошка — дыра
```

TS 4.7 позволяет явно указать вариантность: `interface Producer<out T>`, `interface Consumer<in T>`.

## Типизация API-контракта

Цель: бэк и три фронта не могут разойтись в форме данных. В MiniCloud цепочка такая:

```mermaid
flowchart LR
  C["packages/contracts (interface Server, ServerStatus)"] --> DTO["api: ServerDto implements Server"]
  C --> M["api: toServer(entity): Server"]
  C --> AC["packages/api-client: request с типом Server"]
  AC --> P["panel (Pinia)"]
  AC --> S["support (TanStack Query)"]
  AC --> N["site (Nuxt)"]
  C --> W["worker: ServerCommandMessage"]
```

1. **Контракт** — только типы и константы: `interface Server`, `type ServerStatus`, `Page<T>`, `ApiError`.
2. **Бэкенд** — DTO `implements` контракт, а мапперы сущность → контракт имеют явный тип результата `(s: ServerEntity): Server`. Лишнее поле сущности (например, хэш пароля) не попадёт наружу, а забытое — ошибка компиляции.
3. **Клиент** — `request<Server>('GET', ...)` возвращает `Promise<Server>`; фронты не пишут типы ответов руками.

::: warning Граница доверия
Внутри `request` есть `return payload as T` — **непроверенное утверждение**. Если бэк задеплоен с другой версией контракта, фронт узнает об этом в рантайме. Монорепо снижает риск (всё собирается вместе), но не убирает его при раздельных деплоях.
:::

Варианты сильнее: zod-схемы в контрактах с `z.infer` (одна схема = тип + рантайм-проверка), генерация клиента из OpenAPI (Nest Swagger уже есть в api), tRPC/ts-rest для end-to-end типов.

## Runtime-валидация vs типы

Типы **стираются при компиляции**. Всё, что приходит снаружи процесса, — `unknown`, пока не проверено.

|                 | class-validator (+ class-transformer)             | zod                                 |
| --------------- | ------------------------------------------------- | ----------------------------------- |
| Стиль           | декораторы на классах DTO                         | схема-значение, тип через `z.infer` |
| Источник истины | класс + декораторы, тип отдельно                  | схема, тип выводится                |
| Экосистема      | NestJS `ValidationPipe`, Swagger                  | React Hook Form, tRPC, фронт и бэк  |
| Требует         | `experimentalDecorators`, `emitDecoratorMetadata` | ничего                              |

```ts
// бэк: class-validator
export class CreateServerDto implements CreateServerRequest {
  @Matches(/^[a-z0-9][a-z0-9-]{2,31}$/)
  name: string;
  @IsString()
  @MaxLength(32)
  planId: string;
}

// фронт: zod
export const serverSearchSchema = z.object({
  q: z.string().trim().max(255),
  status: z.union([z.enum(SERVER_STATUSES), z.literal('')]),
});
export type ServerSearchForm = z.infer<typeof serverSearchSchema>;

// парсинг неизвестных данных
const result = serverSearchSchema.safeParse(JSON.parse(raw));
if (!result.success) console.log(result.error.issues);
else result.data.status; // типизировано
```

## Type-level задачи с решениями

### DeepPartial и DeepReadonly

```ts
type DeepPartial<T> = T extends (...args: any[]) => any
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

type DeepReadonly<T> = T extends (...args: any[]) => any
  ? T
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

type Config = { rabbit: { url: string; prefetch: number }; simulation: { failureRate: number } };
const patch: DeepPartial<Config> = { rabbit: { prefetch: 10 } }; // ок
```

Функции выделены отдельно, иначе их превратит в пустой объект. Массивы обрабатываются корректно, потому что mapped type гомоморфный.

### Пути объекта и Get по пути

```ts
type Paths<T> = T extends object
  ? { [K in keyof T & string]: T[K] extends object ? K | `${K}.${Paths<T[K]>}` : K }[keyof T &
      string]
  : never;

type Get<T, P extends string> = P extends `${infer H}.${infer R}`
  ? H extends keyof T
    ? Get<T[H], R>
    : never
  : P extends keyof T
    ? T[P]
    : never;

type CfgPath = Paths<Config>;
// 'rabbit' | 'rabbit.url' | 'rabbit.prefetch' | 'simulation' | 'simulation.failureRate'

declare function getConfig<P extends Paths<Config>>(path: P): Get<Config, P>;
getConfig('rabbit.prefetch'); // number
getConfig('rabbit.port'); // ошибка
```

### Строго типизированный EventEmitter

```ts
type Events = {
  status: [event: ServerStatusEvent];
  error: [error: Error, attempt: number];
};

class TypedEmitter<E extends Record<string, unknown[]>> {
  private handlers: { [K in keyof E]?: Array<(...args: E[K]) => void> } = {};
  on<K extends keyof E>(event: K, fn: (...args: E[K]) => void) {
    (this.handlers[event] ??= []).push(fn);
  }
  emit<K extends keyof E>(event: K, ...args: E[K]) {
    this.handlers[event]?.forEach((fn) => fn(...args));
  }
}
const bus = new TypedEmitter<Events>();
bus.on('error', (e, attempt) => console.log(e.message, attempt)); // типы выведены
bus.emit('status', 42); // ошибка
```

### Сделать часть полей опциональными

```ts
type PartialBy<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
type Simplify<T> = { [K in keyof T]: T[K] } & {}; // «раскрыть» пересечение в подсказке IDE

type NewServer = Simplify<PartialBy<Server, 'id' | 'ip' | 'createdAt'>>;
```

### Проверка обработчиков для каждого статуса

```ts
const LABELS = {
  pending: 'В очереди',
  provisioning: 'Создаётся',
  running: 'Работает',
  failed: 'Ошибка',
  starting: 'Запускается',
  stopping: 'Останавливается',
  stopped: 'Остановлен',
  deleting: 'Удаляется',
  deleted: 'Удалён',
} satisfies Record<ServerStatus, string>;
// забыл статус → ошибка; лишний ключ → ошибка; при этом LABELS.running остаётся литералом
```

## В MiniCloud

- [server-status.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/server-status.ts) — `(typeof SERVER_STATUSES)[number]` (typeof + indexed access) и `Readonly<Record<ServerStatus, readonly ServerStatus[]>>` — mapped-утилита, которая заставляет описать переходы для **каждого** статуса.
- [api.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/api.ts) — `Page<T>` и `JwtPayload.role: User['role']`; `SupportServerQuery extends PageQuery` — композиция интерфейсов запросов.
- [client.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/client.ts) — generic `request<T>`, каждый метод фиксирует `T` контрактным типом; `type ApiClient = ReturnType<typeof createApiClient>` — тип выводится из фабрики; `type Query = Record<string, string | number | undefined>`. И честная граница доверия `payload as T`.
- [server-command.handler.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.handler.ts) — `Record<Exclude<ServerCommandType, 'provision'>, { from: ServerStatus; to: ServerStatus }>`: таблица шагов, где компилятор требует ровно `start`, `stop`, `delete`; `Partial<Pick<ServerEntity, 'ip'>>` для патча; `Pick<ServerCommandMessage, 'type'>` в `skip`.
- [mappers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/mappers.ts) — явные типы результата `(s: ServerEntity): Server` держат формат на проводе равным контракту.
- Runtime-валидация: в api глобальный `ValidationPipe` с `whitelist` и `forbidNonWhitelisted` ([configure-app.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/configure-app.ts)) + декораторы class-validator в [server.dto.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/dto/server.dto.ts); в support — zod-схемы с `z.infer` и `z.enum(SERVER_STATUSES)` в [schemas.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/schemas.ts).

::: tip Что бы улучшил

1. Worker делает `JSON.parse(...) as ServerCommandMessage` в [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts) — тело сообщения не валидируется по форме, отлавливается только невалидный JSON. Добавил бы zod-схему сообщения в contracts и отправлял бы в DLQ всё, что не проходит `safeParse`.
2. `id: string` везде — можно ввести branded `ServerId`/`UserId`, чтобы не перепутать `ownerId` и `serverId` в сигнатурах сервисов.
3. Ответы api-client можно проверять схемами в dev-режиме, чтобы ловить рассинхрон контракта до продакшена.
   :::

## Вопросы на собеседовании

::: details Что делает keyof и чем typeof в типах отличается от typeof в JS?
`keyof T` даёт union ключей типа. `typeof x` в позиции типа берёт статический тип переменной или функции — это мост из мира значений в мир типов; в выражении `typeof` — обычный JS-оператор, возвращающий строку. Связка `keyof typeof OBJ` даёт ключи константного объекта.
:::

::: details Что такое mapped types и какие у них модификаторы?
Тип, который проходит по ключам (`[K in keyof T]`) и строит новое свойство для каждого. Модификаторы `readonly` и `?` можно добавлять и снимать через `+`/`-`: так сделаны `Partial`, `Required`, `Readonly`. С TS 4.1 ключи можно переименовывать через `as`, а `as never` удаляет ключ.
:::

::: details Как работает infer?
Внутри условия `extends` объявляет переменную типа, которую компилятор выводит сопоставлением с образцом. Например, `T extends Promise<infer U> ? U : T` достаёт тип из промиса. Переменная доступна только в истинной ветке. Так реализованы `ReturnType`, `Parameters`, `Awaited`.
:::

::: details Что такое дистрибутивные условные типы?
Если в условии голый параметр типа, а в него передан union, условие применяется к каждому члену отдельно, а результаты объединяются. На этом работают `Exclude` и `Extract`. Отключается обёрткой в кортеж: `[T] extends [U]`. Побочный эффект — `never` на входе даёт `never` на выходе.
:::

::: details Реализуй Pick и Omit
`type MyPick<T, K extends keyof T> = { [P in K]: T[P] }` — mapped type по подмножеству ключей. `type MyOmit<T, K extends PropertyKey> = MyPick<T, Exclude<keyof T, K>>` — выбираем все ключи, кроме исключённых. Встроенный `Omit` не проверяет, что ключ существует.
:::

::: details Реализуй ReturnType и Awaited
`type MyReturnType<F extends (...args: any) => any> = F extends (...args: any) => infer R ? R : never`. `type MyAwaited<T> = T extends PromiseLike<infer U> ? MyAwaited<U> : T` — рекурсия разворачивает вложенные промисы. Настоящий `Awaited` ещё аккуратно обходит `null`/`undefined` и проверяет сигнатуру `then`.
:::

::: details Что такое template literal types и где они полезны?
Строковые литеральные типы, собранные шаблоном: `` `on${Capitalize<K>}` ``. При union в подстановке получается декартово произведение. Полезны для имён событий, routing key, путей объекта, CSS-классов, парсинга параметров маршрута через `infer`.
:::

::: details Как сделать номинальный тип в TypeScript?
Через branded type: пересечение базового типа с фантомным полем, например `string & { readonly [brand]: 'UserId' }`. Значение получают только через функцию-конструктор, которая проверяет и делает `as`. В рантайме это обычная строка, а компилятор не даст перепутать `UserId` и `ServerId`.
:::

::: details Что такое ковариантность и контравариантность?
Ковариантность — подтипы сохраняются: массив собак можно передать как массив животных; так ведут себя возвращаемые значения. Контравариантность — наоборот: функцию, принимающую животное, можно использовать там, где ждут обработчик собак; так ведут себя параметры при `strictFunctionTypes`. Параметры методов в TS бивариантны — известная дыра ради совместимости.
:::

::: details Типы есть, зачем ещё валидация?
Типы стираются при компиляции и описывают только то, что мы предполагаем о данных. HTTP-тело, сообщение из очереди, localStorage, ответ стороннего API могут быть чем угодно. Поэтому на границах — `unknown` и рантайм-валидация: в Nest — `ValidationPipe` с class-validator, на фронте или в общих пакетах — zod, где из схемы выводится тип.
:::

::: details Чем zod отличается от class-validator?
class-validator навешивает декораторы на класс, требует legacy-декораторов и метаданных, отлично интегрирован с Nest и Swagger. zod — схема как обычное значение, тип выводится через `z.infer`, работает везде без настроек компилятора, удобен на фронте и в общих пакетах. В MiniCloud api на class-validator, а консоль поддержки — на zod.
:::

::: details Как обеспечить типобезопасность между бэком и фронтом?
Общий пакет контрактов в монорепо: DTO бэка `implements` интерфейсы, мапперы имеют явный тип результата, api-client параметризует запросы этими типами, фронты используют только клиент. Сильнее — схемы как источник правды (zod) или кодогенерация из OpenAPI. Надо помнить, что на границе HTTP типы — это обещание, а не проверка.
:::

::: details Почему IsString от string или number даёт boolean?
Условный тип дистрибутивен: проверяется отдельно `string` (true) и `number` (false), результат — `true | false`, то есть `boolean`. Чтобы проверить union целиком, надо обернуть: `[T] extends [string]`.
:::

::: details Что такое const type parameter и NoInfer?
`<const T>` (TS 5.0) заставляет выводить аргумент как с `as const` — литералы и readonly-кортежи без `as const` у вызова. `NoInfer<T>` (TS 5.4) запрещает выводить параметр из конкретного аргумента, чтобы он брался из другого, — например, значение должно быть одним из ранее переданных вариантов.
:::

## Шпаргалка

- `keyof T` — ключи; `typeof x` — тип значения; `T[K]` — тип свойства; `T[number]` — элемент массива.
- Mapped: `{ [K in keyof T]: ... }`, модификаторы `-readonly`, `-?`, переименование `as`, удаление `as never`.
- Conditional: `T extends U ? X : Y`; `infer` — вывести кусок типа.
- Голый `T` + union = дистрибутивность; `[T] extends [U]` — отключить.
- `IsNever` только через `[T] extends [never]`.
- Template literal: `` `${A}.${B}` `` даёт декартово произведение.
- `Partial/Required/Readonly/Pick/Record` — mapped; `Exclude/Extract/ReturnType/Parameters/Awaited/InstanceType` — conditional.
- `Omit = Pick + Exclude`, ключ не проверяется, на union не дистрибутивен.
- Branded: `T & { readonly [brand]: 'Name' }`.
- Параметры функций контравариантны, методов — бивариантны, массивы ковариантны (небезопасно).
- `satisfies Record<Union, X>` — полнота без потери литералов.
- Типы стираются → на границах `unknown` + zod/class-validator.
- `as T` в api-client — граница доверия, не проверка.

## Почитать

- [TypeScript Handbook: Type Manipulation](https://www.typescriptlang.org/docs/handbook/2/types-from-types.html)
- [TypeScript: Utility Types](https://www.typescriptlang.org/docs/handbook/utility-types.html)
- [TypeScript: Conditional Types](https://www.typescriptlang.org/docs/handbook/2/conditional-types.html)
- [roadmap.sh: TypeScript](https://roadmap.sh/typescript)
- [zod](https://zod.dev/)
- [NestJS: Validation](https://docs.nestjs.com/techniques/validation)
