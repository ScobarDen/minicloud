# ООП

Объектно-ориентированное программирование (object-oriented programming, OOP) — способ строить программу из объектов, которые хранят состояние и поведение вместе. Для fullstack на TS это не теория: NestJS целиком построен на классах, DI и декораторах, а на собеседовании почти всегда спрашивают «4 принципа» и «композиция vs наследование».

## Класс и объект

**Класс** (class) — чертёж: какие поля и методы будут у объектов. **Объект** (object, instance) — конкретный экземпляр, созданный по чертежу через `new`.

```ts
class Server {
  constructor(
    public readonly id: string,
    public name: string,
    private status: 'pending' | 'running' | 'stopped' = 'pending',
  ) {}

  start(): void {
    if (this.status !== 'stopped') throw new Error(`Cannot start from ${this.status}`);
    this.status = 'running';
  }

  getStatus() {
    return this.status;
  }
}

const web = new Server('s1', 'web-1'); // объект, экземпляр класса Server
```

- `constructor(public readonly id: string)` — **parameter properties** в TS: объявляют поле и присваивают его одной строкой.
- Состояние (поля) + поведение (методы) живут вместе — это и есть идея ООП.

::: warning Подводный камень
В JS класс — это синтаксический сахар над функциями-конструкторами и прототипами. `typeof Server === 'function'`. Подробнее — в [JavaScript](/lang/javascript).
:::

## Четыре принципа

На собеседовании ждут ровно эти четыре слова и по примеру на каждое.

### Инкапсуляция (encapsulation)

Скрыть внутреннее состояние и дать менять его только через методы, которые соблюдают правила (инварианты). Объект сам отвечает за свою корректность.

```ts
class Wallet {
  #balanceCents = 0; // снаружи не достать

  deposit(amountCents: number): void {
    if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error('Invalid amount');
    this.#balanceCents += amountCents;
  }

  withdraw(amountCents: number): void {
    if (amountCents > this.#balanceCents) throw new Error('Insufficient funds');
    this.#balanceCents -= amountCents;
  }

  get balance(): number {
    return this.#balanceCents;
  }
}
```

Зачем: если баланс можно поменять напрямую (`wallet.balance = -100`), инвариант «баланс не отрицательный» держится на честном слове всех, кто трогает объект.

::: warning Подводный камень
Инкапсуляция — это не «сделать всё private и написать геттер и сеттер на каждое поле». Сеттер без проверок ничего не инкапсулирует. Смысл в том, чтобы наружу торчали **операции предметной области** (`withdraw`), а не поля.
:::

### Наследование (inheritance)

Класс-потомок получает поля и методы родителя и может их расширить или переопределить. Отношение «является» (is-a).

```ts
class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

class NotFoundError extends HttpError {
  constructor(what: string) {
    super(404, `${what} not found`);
  }
}

const e = new NotFoundError('Server');
e instanceof HttpError; // true
e instanceof Error; // true
```

Зачем: переиспользование кода и общий тип для полиморфизма. Именно так устроены исключения Nest: `NotFoundException extends HttpException extends Error`.

::: warning Подводный камень
Глубокие иерархии хрупкие: изменение базового класса ломает потомков (fragile base class problem). Правило большого пальца — не глубже 2–3 уровней, а для переиспользования поведения предпочитать композицию.
:::

### Полиморфизм (polymorphism)

Один интерфейс — много реализаций. Код работает с абстракцией и не знает, какой конкретно объект перед ним.

```ts
interface Notifier {
  send(to: string, text: string): Promise<void>;
}

class EmailNotifier implements Notifier {
  async send(to: string, text: string) {
    /* SMTP */
  }
}

class TelegramNotifier implements Notifier {
  async send(to: string, text: string) {
    /* Bot API */
  }
}

async function notifyAll(notifiers: Notifier[], to: string, text: string) {
  await Promise.all(notifiers.map((n) => n.send(to, text))); // кто именно отправит — неважно
}
```

Виды полиморфизма, которые стоит назвать:

| Вид                              | Что это                              | Пример в TS                                                         |
| -------------------------------- | ------------------------------------ | ------------------------------------------------------------------- |
| **Подтипов** (subtype)           | Работаем через базовый тип/интерфейс | `Notifier` выше                                                     |
| **Параметрический** (parametric) | Дженерики: один код для любых типов  | `function first<T>(xs: T[]): T`                                     |
| **Ad-hoc**                       | Перегрузка функций                   | `function parse(x: string): Date; function parse(x: number): Date;` |

::: warning Подводный камень
В TS типизация структурная (structural typing): объект подходит под интерфейс, если у него есть нужные поля, даже без `implements`. `implements` — это проверка на этапе компиляции, а не связь в рантайме. `instanceof` на интерфейс не работает: интерфейсов в JS нет.
:::

### Абстракция (abstraction)

Выделить существенное и спрятать детали. Пользователь абстракции знает **что** она делает, но не **как**.

```ts
interface ServerProvisioner {
  provision(planId: string): Promise<{ ip: string }>;
}
// Вызывающему всё равно, KVM там, VMware или симулятор.
```

Разница с инкапсуляцией, которую любят спрашивать: **абстракция** — про внешний контракт (что показываем), **инкапсуляция** — про защиту внутреннего состояния (что прячем и как охраняем инварианты).

## Композиция vs наследование

**Композиция** (composition) — объект содержит другие объекты и делегирует им работу. Отношение «имеет» (has-a). Принцип из GoF: **«предпочитай композицию наследованию»** (favor composition over inheritance).

```ts
// Наследование: хочется сервис, который логирует и кэширует...
class LoggingCachingServersService extends CachingServersService {} // комбинаторный взрыв классов

// Композиция: собираем поведение из частей
class ServersService {
  constructor(
    private readonly repo: ServerRepository,
    private readonly cache: Cache,
    private readonly logger: Logger,
  ) {}

  async get(id: string) {
    const cached = await this.cache.get(id);
    if (cached) return cached;
    this.logger.log(`cache miss ${id}`);
    return this.repo.findById(id);
  }
}
```

|              | Наследование                                                | Композиция                           |
| ------------ | ----------------------------------------------------------- | ------------------------------------ |
| Связь        | is-a, на этапе компиляции                                   | has-a, можно менять в рантайме       |
| Связанность  | Сильная: потомок знает детали родителя                      | Слабая: только интерфейс зависимости |
| Тестирование | Трудно подменить родителя                                   | Легко подменить зависимость моком    |
| Когда        | Настоящая иерархия типов (ошибки, UI-компоненты фреймворка) | Почти всегда для бизнес-логики       |

DI в NestJS — это композиция в чистом виде: сервис получает зависимости в конструкторе и делегирует им работу.

## Интерфейсы и абстрактные классы

```ts
interface Repository<T> {
  findById(id: string): Promise<T | null>;
  save(entity: T): Promise<T>;
}

abstract class BaseConsumer<M> {
  // шаблонный метод: общий алгоритм, конкретный шаг — у потомка
  async onMessage(raw: Buffer): Promise<void> {
    const message = JSON.parse(raw.toString()) as M;
    await this.handle(message);
  }
  protected abstract handle(message: M): Promise<void>;
}

class ProvisionConsumer extends BaseConsumer<{ serverId: string }> {
  protected async handle(m: { serverId: string }) {
    /* ... */
  }
}
```

|                                        | `interface`                           | `abstract class`       |
| -------------------------------------- | ------------------------------------- | ---------------------- |
| Реализация методов                     | Нет                                   | Может быть             |
| Поля с состоянием, конструктор         | Нет                                   | Да                     |
| Существует в рантайме                  | Нет (стирается)                       | Да (это обычный класс) |
| Множественность                        | `implements A, B`                     | `extends` только один  |
| Можно использовать как DI-токен в Nest | Нет, нужен строковый/символьный токен | Да                     |

::: warning Подводный камень в NestJS
Интерфейс нельзя внедрить по типу: после компиляции его нет, и Nest не знает, что подставить. Варианты: внедрять абстрактный класс как токен (`{ provide: Notifier, useClass: EmailNotifier }`, где `Notifier` — abstract class) или строковый/`Symbol`-токен с `@Inject(NOTIFIER)`.
:::

## Модификаторы доступа

| Модификатор             | Где виден                                                    | Проверка                               |
| ----------------------- | ------------------------------------------------------------ | -------------------------------------- |
| `public` (по умолчанию) | Везде                                                        | —                                      |
| `protected`             | В классе и потомках                                          | Только компилятор TS                   |
| `private`               | Только в классе                                              | Только компилятор TS                   |
| `#field`                | Только в классе                                              | **Рантайм** JS (настоящая приватность) |
| `readonly`              | Можно читать, присвоить только в объявлении или конструкторе | Только компилятор TS                   |

```ts
class Token {
  private secret = 's3cr3t';
  #realSecret = 'hidden';
}

const t = new Token();
// t.secret              — ошибка компиляции, но...
(t as any).secret; // 's3cr3t' — в рантайме доступно
// (t as any).#realSecret — синтаксическая ошибка: доступа нет вообще
JSON.stringify(t); // '{"secret":"s3cr3t"}' — #realSecret не сериализуется
```

::: warning Подводный камень
`readonly` — поверхностный: `readonly items: string[]` запрещает переприсвоить массив, но не `items.push()`. Для глубокой неизменяемости — `ReadonlyArray`, `Readonly`, `as const` или `Object.freeze` (тоже поверхностный в рантайме).
:::

## static

Статические члены принадлежат классу, а не экземпляру. Используются для фабричных методов, констант, кэшей на уровне класса.

```ts
class Money {
  private constructor(readonly cents: number) {}

  static fromRubles(rub: number): Money {
    return new Money(Math.round(rub * 100));
  }

  static readonly ZERO = new Money(0);
}

Money.fromRubles(9.99); // фабричный метод вместо публичного конструктора
```

::: warning Подводный камень
Статическое изменяемое состояние — это глобальная переменная в красивой обёртке: сложно тестировать и опасно при нескольких потребителях. В Nest вместо static-синглтонов используй провайдеры: они и так синглтоны в рамках контейнера.
:::

## ООП в JS: прототипы

Под капотом классов в JS — прототипное наследование: у каждого объекта есть ссылка `[[Prototype]]`, по цепочке которой ищутся свойства.

```ts
class A {
  hello() {
    return 'hi';
  }
}
const a = new A();
Object.getPrototypeOf(a) === A.prototype; // true
a.hasOwnProperty('hello'); // false — метод живёт в прототипе, а не в объекте
```

Почему это важно: методы класса общие для всех экземпляров (экономия памяти), а потеря `this` при передаче метода как колбэка — классическая ошибка (`setTimeout(obj.method)`). Подробно про прототипы, `this`, `bind` и стрелочные функции — в [JavaScript](/lang/javascript).

## Где ООП в NestJS

| Конструкция Nest                                            | Какой принцип ООП                                                       |
| ----------------------------------------------------------- | ----------------------------------------------------------------------- |
| `@Injectable()` сервис с зависимостями в конструкторе       | Композиция + DI                                                         |
| `implements CanActivate`, `ExceptionFilter`, `OnModuleInit` | Интерфейсы и полиморфизм: Nest вызывает метод, не зная конкретный класс |
| `class CreateServerDto` с декораторами class-validator      | Класс как схема данных; декораторы — метаданные                         |
| `NotFoundException extends HttpException`                   | Наследование исключений                                                 |
| `private readonly` зависимости                              | Инкапсуляция                                                            |
| Модули с `exports`                                          | Инкапсуляция на уровне модуля: наружу видно только экспортированное     |

::: info Почему DTO в Nest — классы, а не интерфейсы
Интерфейсы стираются при компиляции, а ValidationPipe и Swagger должны в рантайме знать поля и правила. Класс с декораторами оставляет метаданные (`reflect-metadata`), по которым работает и валидация, и генерация OpenAPI.
:::

## В MiniCloud

- [server-status.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/server-status.ts) — `InvalidStatusTransitionError extends Error` с `readonly from` и `to`: наследование исключений и неизменяемые поля через parameter properties. `AllExceptionsFilter` ловит его через `instanceof` и превращает в 409.
- [servers.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) — композиция: сервис получает репозитории, `DataSource`, `PlansService` и `RabbitService` в конструкторе (`private readonly`) и делегирует им работу. Метод `transition` — `private`: снаружи нельзя поменять статус в обход машины состояний и записи в историю. Это инкапсуляция инварианта «каждая смена статуса = строка в `server_events`».
- [jwt-auth.guard.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/auth/jwt-auth.guard.ts) и [roles.guard.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/auth/roles.guard.ts) — полиморфизм: оба `implements CanActivate`, Nest вызывает `canActivate` у каждого, не зная, что внутри.
- [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts) — `implements OnApplicationBootstrap`: lifecycle-хук через интерфейс.
- [apps/worker/src/rabbit/rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/rabbit/rabbit.service.ts) — `private _channel` и публичный геттер `channel`, который бросает ошибку, если канал не готов: инкапсуляция вместо «поле может быть undefined, проверяй сам».
- Абстрактных классов и иерархий наследования в бизнес-коде нет — и это осознанно: всё собрано композицией через DI.

## Вопросы на собеседовании

::: details Назови 4 принципа ООП.
Инкапсуляция — скрываем состояние и даём менять его только через методы, которые держат инварианты. Наследование — потомок получает поведение родителя. Полиморфизм — один интерфейс, разные реализации, код работает с абстракцией. Абстракция — выделяем существенное, прячем детали реализации.
:::

::: details Чем инкапсуляция отличается от абстракции?
Абстракция определяет, **что** объект показывает наружу (контракт). Инкапсуляция — **как** защищено внутреннее состояние, чтобы его нельзя было испортить в обход правил. Абстракция — про дизайн интерфейса, инкапсуляция — про сокрытие реализации и инварианты.
:::

::: details Почему «композиция лучше наследования»?
Наследование создаёт сильную связь на этапе компиляции: потомок зависит от деталей родителя, изменения базового класса ломают потомков, а комбинации поведения приводят к взрыву классов. Композиция собирает поведение из независимых частей через интерфейсы, их легко подменить в тестах и в рантайме. Наследование оставляю для настоящих иерархий типов, например исключений.
:::

::: details Чем интерфейс отличается от абстрактного класса в TS?
Интерфейс — только контракт, без реализации, и существует лишь при компиляции. Абстрактный класс может содержать реализацию, поля, конструктор и существует в рантайме. Класс может реализовать несколько интерфейсов, но наследовать только один класс. В Nest абстрактный класс можно использовать как DI-токен, интерфейс — нет.
:::

::: details Чем `private` отличается от `#private`?
`private` — проверка только компилятором TS; в рантайме поле обычное, доступно через `as any` и попадает в `JSON.stringify`. `#field` — нативная приватность JS: доступа извне нет вообще, даже через рефлексию, и в JSON оно не попадает.
:::

::: details Что такое полиморфизм? Приведи пример из Nest.
Возможность работать с разными объектами через общий интерфейс. В Nest все guards реализуют `CanActivate`, и фреймворк вызывает `canActivate()` у каждого, не зная, проверяет он JWT или роли. Так же работают `ExceptionFilter`, `PipeTransform`, `NestInterceptor`.
:::

::: details Что такое структурная типизация?
В TS совместимость типов определяется формой, а не именем: объект подходит под интерфейс, если у него есть все нужные поля нужных типов, даже без `implements`. Противоположность — номинальная типизация (Java, C#), где важно объявленное имя типа.
:::

::: details Почему в Nest нельзя внедрить зависимость по интерфейсу?
Интерфейсы стираются при компиляции, а DI работает в рантайме по метаданным типов параметров конструктора. Для интерфейса там окажется `Object`. Решение — токен: абстрактный класс или `Symbol`/строка с `@Inject(TOKEN)`.
:::

::: details Что такое static и когда его использовать?
Член класса, а не экземпляра. Хорош для фабричных методов (`Money.fromRubles`), констант и чистых утилит. Плох для изменяемого состояния — это скрытая глобальная переменная, которую сложно тестировать.
:::

::: details Как работают классы в JS под капотом?
Класс — сахар над функцией-конструктором: методы кладутся в `Class.prototype`, а `new` создаёт объект с `[[Prototype]]`, указывающим на него. `extends` выстраивает цепочку прототипов. Поэтому методы общие для всех экземпляров, а `this` определяется при вызове.
:::

::: details Что такое fragile base class?
Проблема хрупкого базового класса: изменение в родителе, вроде безобидного (новый метод, другой порядок вызовов), ломает потомков, которые полагались на старое поведение. Лечится неглубокими иерархиями и композицией.
:::

::: details Почему DTO в NestJS — классы?
ValidationPipe и Swagger должны в рантайме знать поля и правила валидации. Декораторы class-validator записывают метаданные на класс, а интерфейс после компиляции исчезает. Плюс `transform: true` создаёт экземпляр DTO с дефолтами.
:::

::: details Что такое `readonly` и насколько он «read-only»?
Запрет переприсваивания свойства после инициализации, проверяемый только компилятором. Он поверхностный: содержимое массива или объекта в `readonly`-поле менять можно. Для глубокой неизменяемости нужны `ReadonlyArray`, `as const` или `Object.freeze`.
:::

## Шпаргалка

- **Класс** — чертёж, **объект** — экземпляр.
- **4 принципа:** инкапсуляция (прячем состояние, держим инварианты), наследование (is-a), полиморфизм (один интерфейс — много реализаций), абстракция (что, а не как).
- **Композиция > наследование**: has-a, слабая связь, легко мокать. DI в Nest — композиция.
- `interface` — только контракт, стирается; `abstract class` — может иметь код и живёт в рантайме, годится как DI-токен.
- `private` — только TS; `#field` — настоящая приватность в рантайме; `readonly` — поверхностный.
- `static` — для фабрик и констант, не для изменяемого состояния.
- Классы в JS = прототипы + сахар; методы в `prototype`.
- DTO в Nest — классы, потому что валидации нужны метаданные в рантайме.

## Почитать

- [typescriptlang.org — Classes](https://www.typescriptlang.org/docs/handbook/2/classes.html) — модификаторы, абстрактные классы, parameter properties.
- [MDN — Private properties](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes/Private_properties) — `#field`.
- [learn.javascript.ru — Классы](https://learn.javascript.ru/classes) — классы и прототипы на русском.
- [refactoring.guru — Design patterns](https://refactoring.guru/ru/design-patterns) — где ООП встречается с паттернами.
- [docs.nestjs.com — Custom providers](https://docs.nestjs.com/fundamentals/custom-providers) — токены и внедрение по абстракции.
