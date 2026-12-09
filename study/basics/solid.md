# SOLID и принципы чистого кода

SOLID — пять принципов проектирования классов и модулей, которые делают код проще менять. На собеседовании middle+ почти всегда просят расшифровать буквы и привести пример; хороший ответ — пример «было плохо → стало хорошо» и где это в Nest.

## S — Single Responsibility Principle

**Принцип единственной ответственности:** у модуля должна быть одна причина для изменения. Формулировка Роберта Мартина: модуль отвечает перед одним «актором» (одной группой людей, которые просят изменения).

```ts
// Плохо: и бизнес-правила, и HTTP, и SQL, и письма
class OrderController {
  async create(req: Request, res: Response) {
    if (!/^[a-z0-9-]{3,32}$/.test(req.body.name)) return res.status(400).end();
    const [rows] = await db.query('INSERT INTO servers ...');
    await smtp.send(req.user.email, 'Server ordered');
    res.status(202).json(rows);
  }
}

// Хорошо: у каждого своя причина меняться
class CreateServerDto {
  @Matches(/^[a-z0-9][a-z0-9-]{2,31}$/) name!: string; // правила формата — валидация
}
class ServersController {
  constructor(private readonly servers: ServersService) {}
  @Post()
  @HttpCode(202)
  create(@Body() dto: CreateServerDto, @CurrentUser() user: JwtPayload) {
    return this.servers.order(user, dto); // только HTTP
  }
}
class ServersService {
  /* бизнес-логика заказа */
}
class NotificationService {
  /* письма */
}
```

::: warning Подводный камень
SRP — не «один метод на класс». Слишком мелкое дробление даёт десятки классов-однострочников и размазывает логику. Критерий — причины изменения, а не количество строк.
:::

## O — Open/Closed Principle

**Принцип открытости/закрытости:** модуль открыт для расширения, но закрыт для изменения. Новое поведение добавляется новым кодом, а не правкой старого.

```ts
// Плохо: каждый новый провайдер — правка switch
function charge(method: string, amount: number) {
  switch (method) {
    case 'card':
      return chargeCard(amount);
    case 'sbp':
      return chargeSbp(amount);
    // добавить crypto — лезть сюда и рисковать сломать остальное
  }
}

// Хорошо: новый способ оплаты — новый класс
interface PaymentMethod {
  readonly id: string;
  charge(amountCents: number): Promise<void>;
}

class PaymentService {
  private readonly methods: Map<string, PaymentMethod>;
  constructor(methods: PaymentMethod[]) {
    this.methods = new Map(methods.map((m) => [m.id, m]));
  }
  charge(methodId: string, amountCents: number) {
    const method = this.methods.get(methodId);
    if (!method) throw new Error(`Unknown method ${methodId}`);
    return method.charge(amountCents);
  }
}
```

В Nest OCP видно везде: новый guard, pipe или interceptor добавляется декоратором, а не правкой ядра фреймворка.

::: warning Подводный камень
Не надо делать «точки расширения» заранее для всего подряд — это нарушение YAGNI. Выделяй абстракцию, когда появилась вторая-третья реализация или явная потребность.
:::

## L — Liskov Substitution Principle

**Принцип подстановки Барбары Лисков:** объект потомка должен работать везде, где ожидается родитель, не ломая поведение. Потомок не усиливает предусловия, не ослабляет постусловия и не бросает неожиданных исключений.

```ts
// Плохо: классический квадрат-прямоугольник
class Rectangle {
  constructor(
    protected w: number,
    protected h: number,
  ) {}
  setWidth(w: number) {
    this.w = w;
  }
  setHeight(h: number) {
    this.h = h;
  }
  area() {
    return this.w * this.h;
  }
}
class Square extends Rectangle {
  setWidth(w: number) {
    this.w = w;
    this.h = w; // неожиданно меняет и высоту
  }
}
function stretch(r: Rectangle) {
  r.setWidth(5);
  r.setHeight(4);
  return r.area(); // ожидаем 20, для Square получим 16
}

// Ещё частый пример из бэкенда:
class ReadOnlyRepo extends Repo {
  save(): never {
    throw new Error('Not supported'); // нарушение LSP: код, ждущий Repo, упадёт
  }
}
```

Как чинить: не наследовать там, где поведение не совместимо. Выделить отдельные интерфейсы (`Shape` с `area()`, `ReadableRepo` и `WritableRepo`).

::: tip Как сказать на собесе
«LSP — это про то, что наследование должно быть поведенческим, а не только синтаксическим. Если потомок бросает `NotImplemented` на методе родителя — иерархия неправильная».
:::

## I — Interface Segregation Principle

**Принцип разделения интерфейсов:** клиент не должен зависеть от методов, которыми не пользуется. Лучше несколько маленьких интерфейсов, чем один «толстый».

```ts
// Плохо
interface ServerStore {
  findById(id: string): Promise<Server | null>;
  search(q: string): Promise<Server[]>;
  statusReport(): Promise<ReportRow[]>;
  updateStatus(id: string, from: Status, to: Status): Promise<boolean>;
}
// Воркеру нужен только findById и updateStatus, но мок в тестах — на все 4 метода.

// Хорошо
interface ServerReader {
  findById(id: string): Promise<Server | null>;
}
interface ServerStatusWriter {
  updateStatus(id: string, from: Status, to: Status): Promise<boolean>;
}
interface SupportQueries {
  search(q: string): Promise<Server[]>;
  statusReport(): Promise<ReportRow[]>;
}
```

TS помогает делать ISP «на лету» через `Pick`: `Pick<ServerEntity, 'id' | 'status'>`.

## D — Dependency Inversion Principle

**Принцип инверсии зависимостей:** модули верхнего уровня не зависят от модулей нижнего уровня — оба зависят от абстракций. Бизнес-логика не знает, что под ней MySQL или RabbitMQ.

```ts
// Плохо: сервис сам создаёт зависимости
class ServersService {
  private rabbit = new AmqpPublisher('amqp://localhost'); // жёсткая связь, не подменить в тесте
}

// Хорошо: зависимости приходят снаружи (DI), сервис знает только контракт
abstract class CommandPublisher {
  abstract publish(type: string, serverId: string): void;
}

@Injectable()
class ServersService {
  constructor(private readonly publisher: CommandPublisher) {}
}

@Module({
  providers: [ServersService, { provide: CommandPublisher, useClass: RabbitCommandPublisher }],
})
class ServersModule {}
```

::: info DIP, DI и IoC — не одно и то же

- **DIP** (Dependency Inversion Principle) — принцип: зависеть от абстракций.
- **DI** (Dependency Injection) — техника: зависимости передаются снаружи (через конструктор), а не создаются внутри.
- **IoC** (Inversion of Control) — общий принцип: не твой код управляет потоком, а фреймворк вызывает твой код. DI-контейнер Nest — реализация IoC.

Можно делать DI без DIP (внедрять конкретный класс) — так в большинстве Nest-проектов, и это нормально, пока не нужна вторая реализация.
:::

## DRY, KISS, YAGNI

| Принцип   | Расшифровка              | Суть                                                               | Где перегибают                                                                       |
| --------- | ------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| **DRY**   | Don't Repeat Yourself    | Каждое **знание** (правило, решение) имеет одно авторитетное место | Склеивают похожий **код** с разным смыслом — получают общий хелпер с десятью флагами |
| **KISS**  | Keep It Simple, Stupid   | Самое простое решение, которое работает                            | «Просто» ≠ «примитивно»: без транзакции проще, но неверно                            |
| **YAGNI** | You Aren't Gonna Need It | Не делай то, что не нужно сейчас                                   | Отказ от очевидно нужного (миграции, валидация) под лозунгом YAGNI                   |

```ts
// DRY правильно: правило переходов статусов — в одном месте (contracts),
// а не if-ами в api, воркере и панели.
export const SERVER_TRANSITIONS = {
  pending: ['provisioning', 'deleting'],
  running: ['stopping', 'deleting'],
  // ...
} as const;

// DRY неправильно: две функции похожи сегодня, но меняются по разным причинам.
// formatPrice для витрины и formatInvoiceAmount для бухгалтерии — пусть останутся разными.
```

::: tip Правило трёх (rule of three)
Первый раз — пишешь. Второй — копируешь, морщась. Третий — выносишь в общее. До третьего раза ещё непонятно, какая абстракция правильная.
:::

## Закон Деметры

**Закон Деметры** (Law of Demeter, principle of least knowledge): объект общается только с «ближайшими друзьями» — своими полями, параметрами и объектами, которые сам создал. Не лезь по цепочке в чужие внутренности.

```ts
// Плохо: «поезд» (train wreck) — знаем всю структуру
const city = order.getCustomer().getAddress().getCity();

// Хорошо: спрашиваем того, кто знает
const city = order.deliveryCity();
```

::: warning Подводный камень
Цепочки над **данными** (DTO, конфиг, fluent API вроде QueryBuilder) — не нарушение. `qb.innerJoin(...).where(...).orderBy(...)` возвращает тот же билдер. Закон про объекты с поведением.
:::

## GRASP кратко

GRASP (General Responsibility Assignment Software Patterns, Крэг Ларман) — принципы «кому отдать ответственность». Спрашивают редко, но знание названий выделяет.

| Принцип                  | Суть                                                      | Пример                                        |
| ------------------------ | --------------------------------------------------------- | --------------------------------------------- |
| **Information Expert**   | Отдай задачу тому, у кого есть данные                     | `canTransition` рядом с таблицей переходов    |
| **Creator**              | Создаёт объект тот, кто его содержит или агрегирует       | Заказ создаёт свои позиции                    |
| **Controller**           | Отдельный объект принимает системные события и делегирует | Nest-контроллер                               |
| **Low Coupling**         | Минимум зависимостей между классами                       | Сервис знает интерфейс, а не реализацию       |
| **High Cohesion**        | Внутри класса всё про одно                                | `RabbitService` только про брокер             |
| **Polymorphism**         | Варианты поведения через полиморфизм, а не `if (type)`    | Стратегии оплаты                              |
| **Pure Fabrication**     | Выдуманный класс без аналога в домене, ради чистоты       | Repository, Mapper                            |
| **Indirection**          | Посредник для развязки                                    | Очередь между api и воркером                  |
| **Protected Variations** | Спрячь нестабильное за стабильным интерфейсом             | `Simulator` вместо прямых вызовов гипервизора |

## Separation of Concerns, cohesion и coupling

- **Separation of Concerns** (SoC, разделение ответственности) — разные аспекты в разных местах: HTTP, бизнес-логика, доступ к данным, представление. SRP — это SoC на уровне класса, слоистая архитектура — на уровне системы.
- **Cohesion** (связность) — насколько всё внутри модуля про одно. Нужна **высокая**.
- **Coupling** (зацепление) — насколько модули зависят друг от друга. Нужно **низкое**.

```mermaid
flowchart LR
  subgraph Good["Высокая связность, низкое зацепление"]
    A1["servers: controller + service + entities"] -->|"интерфейс"| B1["messaging: RabbitService"]
  end
  subgraph Bad["Низкая связность, высокое зацепление"]
    A2["utils.ts: всё подряд"] <--> B2["helpers.ts"]
    B2 <--> C2["common.ts"]
    C2 <--> A2
  end
```

Модуль в Nest — естественная единица высокой связности: сущности, сервис и контроллер одной фичи вместе, наружу — только `exports`.

## Чистый код

### Имена

- Имя отвечает на «что это и зачем»: `idempotencyKey`, а не `key2`; `pendingServers`, а не `arr`.
- Булевы — с `is/has/can/should`: `isConnected()`, `canTransition()`.
- Функции — глаголы: `publishCommand`, `assertTransition`. Классы — существительные: `ServerCommandHandler`.
- Единицы измерения в имени, если не очевидно: `retryDelayMs`, `accessTtlSeconds`, `priceCents`.
- Язык предметной области (ubiquitous language): если бизнес говорит «провижининг», в коде `provision`, а не `createVm`.

### Функции

- Делают одно и на одном уровне абстракции.
- Мало аргументов; больше 3 — объект параметров.
- Ранний выход (guard clauses) вместо вложенных `if`.

```ts
// Плохо
function handle(cmd) {
  if (cmd) {
    if (cmd.type === 'provision') {
      if (server.status === 'pending') {
        /* ... */
      }
    }
  }
}

// Хорошо: как в ServerCommandHandler.handle
async function handle(command: ServerCommandMessage) {
  const server = await repo.findOneBy({ id: command.serverId });
  if (!server) return logMissing(command);
  if (command.type === 'provision') return provision(server);
  const step = SIMPLE_STEPS[command.type];
  if (server.status !== step.from) return skip(command, server);
  await transition(server, step.to);
}
```

### Побочные эффекты

**Побочный эффект** (side effect) — всё, что функция меняет кроме возврата значения: БД, сеть, глобальные переменные, аргументы. **Чистая функция** (pure function) — результат зависит только от аргументов и нет эффектов.

- Отделяй чистую логику от эффектов: `canTransition(from, to)` — чистая, её легко тестировать; `transition()` — эффектная.
- Не мутируй аргументы без явной причины и не прячь эффекты за «геттерами»: `getUser()`, который создаёт пользователя, — ловушка.
- **Command-Query Separation** (CQS): метод либо меняет состояние (команда), либо возвращает данные (запрос), но не оба сразу. Исключения допустимы (`stack.pop()`), но осознанно.

### Комментарии

Хороший комментарий объясняет **почему**, а не **что**. В MiniCloud это видно: комментарии вида «публикация после коммита, потому что...» и «404, а не 403, потому что...» — ровно то, что не выразить кодом.

## В MiniCloud

- **DIP через DI:** [servers.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) получает `Repository`, `DataSource`, `PlansService`, `RabbitService` через конструктор. В [servers.service.spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.spec.ts) они подменяются через `{ provide: RabbitService, useValue: rabbit }` — сервис даже не замечает. Абстракций-интерфейсов поверх `RabbitService` нет (внедряется конкретный класс) — это DI без строгого DIP, осознанный KISS. Если появится второй брокер — выделил бы абстрактный `CommandPublisher`.
- **Protected Variations / DIP в воркере:** [simulator.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/simulator.ts) прячет «гипервизор» за классом с `provision()` и `operate()`. Обработчик от него зависит, в тестах он подменяется моком. Замена на настоящий KVM-клиент не тронет `ServerCommandHandler`.
- **SRP:** консьюмер и обработчик разделены. [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts) знает только про ack/retry/DLQ, [server-command.handler.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.handler.ts) — только про домен и «про ack в RabbitMQ ничего не знает» (так написано в шапке). Мапперы в [mappers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/mappers.ts) отвечают только за форму ответа.
- **DRY знаний:** машина состояний в [server-status.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/server-status.ts) — одно место для api, воркера и панели. Формат ошибки — один `AllExceptionsFilter`.
- **OCP:** глобальные guards читают метаданные `@Public()`, `@Roles()`, `@AllowQueryToken()` из [auth.decorators.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/auth/auth.decorators.ts). Новый маршрут меняет поведение защиты декоратором, а не правкой guard.
- **ISP в малом:** воркер маппит свою урезанную `ServerEntity` только с нужными колонками — зависит лишь от того, что использует.

## Вопросы на собеседовании

::: details Расшифруй SOLID.
Single Responsibility — одна причина для изменения. Open/Closed — расширяем новым кодом, не правим старый. Liskov Substitution — потомок подставляется вместо родителя без сюрпризов. Interface Segregation — маленькие интерфейсы под клиента. Dependency Inversion — зависим от абстракций, а не от реализаций.
:::

::: details Приведи пример нарушения SRP.
Контроллер, который валидирует ввод, пишет SQL, шлёт письмо и формирует ответ. У него четыре причины меняться: формат API, схема БД, шаблон письма, правила валидации. Разношу по DTO с валидацией, сервису, репозиторию и сервису уведомлений.
:::

::: details Как в Nest проявляется OCP?
Поведение запроса расширяется guards, pipes, interceptors и filters, которые подключаются декораторами или глобально, без правки ядра и контроллеров. Свои декораторы-метаданные (`@Public()`) меняют поведение глобального guard, не трогая его код.
:::

::: details Что такое LSP и пример нарушения?
Объект потомка должен работать везде, где ожидается родитель. Нарушение — `Square extends Rectangle`, где `setWidth` меняет и высоту, или репозиторий-потомок, который бросает `NotImplemented` на `save()`. Признак — проверки `instanceof` в клиентском коде, чтобы обойти особый случай.
:::

::: details Зачем ISP, если можно просто не вызывать лишние методы?
Зависимость от толстого интерфейса означает, что изменения в ненужных методах задевают тебя: перекомпиляция, правка моков в тестах, ложная связанность. Маленькие интерфейсы делают зависимости явными и тесты проще.
:::

::: details Чем DIP отличается от DI?
DIP — принцип проектирования: высокоуровневый код зависит от абстракций. DI — техника доставки зависимостей снаружи. DI помогает реализовать DIP, но можно внедрять и конкретные классы — тогда это DI без DIP.
:::

::: details Что такое IoC-контейнер в Nest?
Компонент, который по метаданным знает, какие провайдеры есть в модулях, строит граф зависимостей, создаёт экземпляры (по умолчанию синглтоны) и передаёт их в конструкторы. Управление созданием объектов у фреймворка, а не у твоего кода — это и есть инверсия управления.
:::

::: details Как DI помогает тестировать?
Зависимости приходят через конструктор, поэтому в тесте их можно подменить: `Test.createTestingModule({ providers: [Service, { provide: Repo, useValue: mock }] })`. Сервис тестируется без БД и брокера.
:::

::: details DRY всегда хорош?
Нет. DRY — про знания, а не про текст. Два похожих куска, которые меняются по разным причинам, лучше оставить раздельными: преждевременное обобщение даёт хелпер с флагами, который больно менять. Правило трёх: обобщай на третьем повторе.
:::

::: details Что такое KISS и YAGNI, и как они конфликтуют с SOLID?
KISS — делай просто, YAGNI — не делай впрок. Слепое следование SOLID ведёт к интерфейсу на каждый класс и фабрикам ради фабрик. Баланс: сначала простой код, абстракции — когда появилась реальная вторая реализация или боль при тестировании.
:::

::: details Что такое закон Деметры?
Объект общается только с ближайшим окружением и не ходит по цепочкам чужих объектов (`a.getB().getC().do()`). Это снижает связанность: изменение структуры C не ломает A. Для DTO и fluent-билдеров цепочки допустимы.
:::

::: details Что такое high cohesion и low coupling?
Cohesion — насколько всё внутри модуля относится к одной задаче, её хотим высокую. Coupling — насколько модули зависят друг от друга, его хотим низкое. Вместе это даёт модули, которые можно менять и тестировать независимо.
:::

::: details Что такое чистая функция и почему это важно?
Результат зависит только от аргументов, побочных эффектов нет. Её легко тестировать, кэшировать и рассуждать о ней. Хорошая архитектура держит ядро логики чистым, а эффекты (БД, сеть) — на краях.
:::

::: details Что такое CQS?
Command-Query Separation: метод либо меняет состояние, либо возвращает данные. Помогает понимать код: запросы можно вызывать без опаски. CQRS — тот же принцип, поднятый на уровень архитектуры с раздельными моделями для чтения и записи.
:::

## Шпаргалка

- **S** — одна причина меняться. **O** — расширяй, не правь. **L** — потомок подставляется без сюрпризов. **I** — маленькие интерфейсы. **D** — зависи от абстракций.
- **DIP** — принцип, **DI** — техника, **IoC** — фреймворк вызывает тебя.
- **DRY** — про знания, не про текст; правило трёх. **KISS** — просто, но верно. **YAGNI** — не впрок.
- **Деметра** — не ходи по цепочкам чужих объектов.
- **High cohesion, low coupling** — модуль Nest как единица фичи.
- Чистый код: говорящие имена с единицами, guard clauses, эффекты на краях, комментарии «почему».
- В MiniCloud: DI во всех сервисах, `Simulator` как Protected Variations, consumer/handler — SRP, contracts — DRY.

## Почитать

- [refactoring.guru — Принципы и паттерны](https://refactoring.guru/ru/design-patterns) — SOLID в контексте паттернов.
- [docs.nestjs.com — Providers](https://docs.nestjs.com/providers) — DI в Nest.
- [docs.nestjs.com — Custom providers](https://docs.nestjs.com/fundamentals/custom-providers) — `useClass`, `useValue`, `useFactory`, токены.
- [roadmap.sh — Software Design and Architecture](https://roadmap.sh/software-design-architecture) — карта принципов.
- Роберт Мартин, «Чистая архитектура» и «Чистый код» — первоисточник SOLID.
