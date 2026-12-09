# Паттерны проектирования

Паттерн (design pattern) — проверенное решение типовой задачи проектирования с общим названием. Ценность названия в том, что ты говоришь «тут Facade над amqplib» — и коллега сразу понимает структуру. На собеседовании спрашивают «какие паттерны знаешь и где применял», поэтому для каждого ниже есть пример из Node/Nest/фронта/MiniCloud.

::: tip Как отвечать про паттерны
Не перечисляй 23 паттерна GoF. Назови 5–7, которые реально применял, и для каждого — **проблему**, которую он решает, и **место в коде**. «Strategy, чтобы убрать switch по типу команды, — вот здесь» звучит сильнее любого определения.
:::

## Порождающие (creational)

Решают, **как создавать объекты**, чтобы клиент не зависел от конкретных классов.

### Singleton

**Одиночка:** у класса ровно один экземпляр и глобальная точка доступа к нему.

```ts
class Config {
  private static instance?: Config;
  private constructor(readonly dbUrl = process.env.DB_URL ?? '') {}
  static get(): Config {
    return (this.instance ??= new Config());
  }
}
```

- **Где:** модули Node кэшируются после первого `require/import` — экспорт модуля фактически синглтон. Провайдеры Nest по умолчанию — синглтоны в рамках контейнера (scope `DEFAULT`).
- **Подводный камень:** классический Singleton — скрытая глобальная зависимость, его трудно подменить в тестах. В Nest не пиши `static instance` — пусть контейнер управляет временем жизни.

### Factory Method

**Фабричный метод:** создание объекта вынесено в метод или функцию, а клиент получает результат по абстрактному типу.

```ts
interface Notifier {
  send(text: string): Promise<void>;
}

function createNotifier(kind: 'email' | 'telegram'): Notifier {
  return kind === 'email' ? new EmailNotifier() : new TelegramNotifier();
}
```

- **Где:** `NestFactory.create(AppModule)`, `NestFactory.createApplicationContext()`, `useFactory` в провайдерах Nest, `document.createElement`, `createApp()` во Vue, `createPinia()`.
- **Подводный камень:** фабрика ради фабрики, когда реализация одна, — лишний слой. Нужна, когда выбор реализации зависит от конфигурации или рантайма.

### Abstract Factory

**Абстрактная фабрика:** создаёт **семейства** связанных объектов, не указывая конкретные классы.

```ts
interface CloudFactory {
  createVm(): VmApi;
  createDisk(): DiskApi;
  createNetwork(): NetworkApi;
}
class KvmFactory implements CloudFactory {
  /* три KVM-реализации */
}
class VmwareFactory implements CloudFactory {
  /* три VMware-реализации */
}
```

- **Где:** UI-киты с темами (кнопка + поле + модалка в одном стиле), драйверы БД в ORM (каждый драйвер создаёт свой query runner, schema builder и т.п.).
- **Подводный камень:** на практике встречается редко; не тащи её туда, где хватает одной фабричной функции.

### Builder

**Строитель:** пошаговая сборка сложного объекта, часто через fluent-интерфейс.

```ts
const qb = repo
  .createQueryBuilder('server')
  .innerJoin('server.owner', 'owner')
  .where('owner.email LIKE :q', { q: '%@acme.io' })
  .orderBy('server.createdAt', 'DESC')
  .take(20);
```

- **Где:** TypeORM `QueryBuilder`, Swagger `DocumentBuilder`, `Test.createTestingModule({...}).overrideProvider(...).compile()`, `new URLSearchParams()`.
- **Подводный камень:** билдер — изменяемый объект; переиспользование одного билдера в двух местах даёт сюрпризы. Для QueryBuilder есть `.clone()`.

## Структурные (structural)

Решают, **как собирать объекты и классы в более крупные структуры**.

### Adapter

**Адаптер:** приводит чужой интерфейс к тому, который ожидает твой код.

```ts
// Наш код хочет: publish(command)
interface CommandBus {
  publish(cmd: { type: string; serverId: string }): void;
}

// amqplib даёт: channel.publish(exchange, routingKey, Buffer, options)
class AmqpCommandBus implements CommandBus {
  constructor(private readonly channel: Channel) {}
  publish(cmd: { type: string; serverId: string }) {
    this.channel.publish(
      'minicloud.commands',
      `server.${cmd.type}`,
      Buffer.from(JSON.stringify(cmd)),
      {
        persistent: true,
      },
    );
  }
}
```

- **Где:** обёртки над SDK (платёжки, S3, гипервизор), `promisify` из `node:util` (колбэки → промисы), адаптеры Nuxt/Nitro под разные хостинги.
- **Подводный камень:** адаптер не должен содержать бизнес-логику — только преобразование интерфейса.

### Decorator

**Декоратор (GoF):** оборачивает объект, добавляя поведение, с тем же интерфейсом. Обёртки можно вкладывать.

```ts
class CachingPlans implements PlansReader {
  private cache?: Plan[];
  constructor(private readonly inner: PlansReader) {}
  async list() {
    return (this.cache ??= await this.inner.list());
  }
}
const plans = new CachingPlans(new LoggingPlans(new DbPlans(repo)));
```

::: warning Не путай с декораторами TypeScript
`@Injectable()`, `@Get()` — это **декораторы языка** (TS/ES decorators): функции, которые навешивают метаданные или меняют класс/метод при объявлении. Паттерн GoF Decorator — про обёртку объекта в рантайме. Ближе всего к паттерну в Nest — **interceptors**: они оборачивают вызов обработчика (`next.handle().pipe(...)`), добавляя логирование, кэш или таймаут.
:::

- **Где:** interceptors Nest, `withRouter`/HOC в React, middleware Express в каком-то смысле, стримы Node (`pipe(gzip)`).

### Facade

**Фасад:** простой интерфейс к сложной подсистеме.

```ts
class RabbitService {
  publishCommand(type: CommandType, serverId: string, requestedBy: string) {
    /* собрать сообщение, сериализовать, выбрать exchange и routing key, persistent */
  }
  readonly statusEvents$ = new Subject<ServerStatusEvent>();
}
```

- **Где:** `RabbitService` в MiniCloud (комментарий в коде прямо называет его «единственной дверью api в RabbitMQ»), `packages/api-client` над `fetch`, `jQuery` над DOM, сервисы-«оркестраторы» в бэкенде.
- **Подводный камень:** фасад, который разрастается до всего подряд, превращается в God object.

### Proxy

**Заместитель:** объект с тем же интерфейсом, контролирующий доступ к оригиналу: ленивая загрузка, кэш, проверка прав, удалённый вызов.

```ts
const target = { count: 0 };
const reactive = new Proxy(target, {
  set(obj, key, value) {
    console.log(`set ${String(key)} = ${value}`); // здесь Vue запускает перерисовку
    return Reflect.set(obj, key, value);
  },
});
reactive.count++;
```

- **Где:** реактивность Vue 3 построена на ES `Proxy`; lazy relations в TypeORM; reverse proxy (nginx) — тот же принцип на уровне сети; серверный прокси-маршрут Nuxt.
- **Отличие от Decorator:** Proxy контролирует **доступ**, Decorator **добавляет поведение**. Структура одинаковая, намерение разное.

### Composite

**Компоновщик:** древовидная структура, где лист и контейнер имеют общий интерфейс.

```ts
interface PriceItem {
  total(): number;
}
class Line implements PriceItem {
  constructor(private readonly cents: number) {}
  total() {
    return this.cents;
  }
}
class Bundle implements PriceItem {
  constructor(private readonly items: PriceItem[]) {}
  total() {
    return this.items.reduce((s, i) => s + i.total(), 0);
  }
}
```

- **Где:** DOM, дерево компонентов React/Vue, модули Nest (модуль импортирует модули), меню и файловые системы.

## Поведенческие (behavioral)

Решают, **как объекты взаимодействуют и распределяют обязанности**.

### Strategy

**Стратегия:** семейство взаимозаменяемых алгоритмов за одним интерфейсом; выбор — в рантайме.

```ts
const STEPS: Record<'start' | 'stop' | 'delete', { from: Status; to: Status }> = {
  start: { from: 'starting', to: 'running' },
  stop: { from: 'stopping', to: 'stopped' },
  delete: { from: 'deleting', to: 'deleted' },
};
const step = STEPS[command.type]; // вместо switch
```

- **Где:** стратегии Passport (`jwt`, `local`, `google`), выбор транспорта в `@nestjs/microservices`, способы оплаты, алгоритмы сжатия. В MiniCloud — таблицы `COMMAND_TARGET` и `SIMPLE_STEPS`: лёгкая табличная форма стратегии.
- **Подводный камень:** если «стратегии» — это пара значений, хватит объекта-словаря; классы нужны, когда у вариантов разное поведение.

### Observer

**Наблюдатель:** объект оповещает подписчиков об изменениях; подписчики не знают друг о друге.

```ts
import { Subject, filter } from 'rxjs';

const statusEvents$ = new Subject<{ ownerId: string; toStatus: string }>();
const sub = statusEvents$
  .pipe(filter((e) => e.ownerId === 'u1'))
  .subscribe((e) => console.log('status', e.toStatus));
statusEvents$.next({ ownerId: 'u1', toStatus: 'running' });
sub.unsubscribe(); // иначе утечка памяти
```

- **Где:** `EventEmitter` в Node, RxJS, `addEventListener`, `watch` во Vue, подписки Pinia, `EventSource.onmessage`.
- **Подводный камень:** забытая отписка — классическая утечка памяти. В Nest SSE отписка происходит при закрытии соединения автоматически.

### Command

**Команда:** запрос, упакованный в объект: его можно сохранить, поставить в очередь, отменить, повторить.

```ts
interface ServerCommandMessage {
  messageId: string;
  type: 'provision' | 'start' | 'stop' | 'delete';
  serverId: string;
  requestedBy: string;
  occurredAt: string;
}
```

- **Где:** сообщения в очереди — это сериализованные команды. Undo/redo в редакторах, Redux actions, CQRS-команды.
- **В MiniCloud:** `server.provision` в RabbitMQ — команда в чистом виде: отправитель не знает, кто и когда выполнит, команда переживает рестарт и может быть повторена.

### Chain of Responsibility

**Цепочка обязанностей:** запрос проходит по цепочке обработчиков; каждый решает — обработать, передать дальше или прервать.

```ts
type Middleware = (req: Req, next: () => Promise<void>) => Promise<void>;

const auth: Middleware = async (req, next) => {
  if (!req.headers.authorization) throw new UnauthorizedError();
  await next();
};
```

- **Где:** middleware Express/Koa, конвейер запроса Nest (middleware → guards → interceptors → pipes → handler → interceptors → filters), axios interceptors, обработка событий в DOM (всплытие).
- **В MiniCloud:** `JwtAuthGuard` → `RolesGuard` → `ValidationPipe` → контроллер. Порядок guards задан порядком `APP_GUARD` в `AppModule`.

### State

**Состояние:** поведение объекта зависит от его состояния; переходы явные.

```ts
export const SERVER_TRANSITIONS: Record<ServerStatus, readonly ServerStatus[]> = {
  pending: ['provisioning', 'deleting'],
  provisioning: ['running', 'failed', 'deleting'],
  running: ['stopping', 'deleting'],
  // ...
};
export const canTransition = (from: ServerStatus, to: ServerStatus) =>
  SERVER_TRANSITIONS[from].includes(to);
```

- **Классический GoF** делает класс на каждое состояние (`PendingState`, `RunningState`) с методами-переходами. Табличный **конечный автомат** (finite state machine, FSM) проще, когда состояния различаются только допустимыми переходами.
- **Где:** жизненный цикл заказа, платежа, VM; UI-флоу (XState); TCP.
- **В MiniCloud:** главный файл проекта — `server-status.ts`.

### Template Method

**Шаблонный метод:** базовый класс задаёт скелет алгоритма, потомки переопределяют шаги.

```ts
abstract class Importer {
  async run(file: string) {
    const rows = await this.parse(file);
    const valid = rows.filter((r) => this.validate(r));
    await this.save(valid);
  }
  protected abstract parse(file: string): Promise<unknown[]>;
  protected abstract validate(row: unknown): boolean;
  protected abstract save(rows: unknown[]): Promise<void>;
}
```

- **Где:** lifecycle-хуки фреймворков — по сути шаблонный метод наоборот: фреймворк задаёт скелет запуска, а ты реализуешь `onModuleInit`, `onApplicationBootstrap`, `mounted()`.
- **Подводный камень:** держится на наследовании — композиция (передать шаги функциями) часто гибче.

### Iterator

**Итератор:** последовательный обход коллекции без раскрытия её устройства.

```ts
async function* readPages(
  fetchPage: (page: number) => Promise<{ items: string[]; total: number }>,
) {
  for (let page = 1; ; page++) {
    const { items } = await fetchPage(page);
    if (items.length === 0) return;
    yield* items;
  }
}

for await (const id of readPages(api)) {
  /* обрабатываем по одному, не загружая всё в память */
}
```

- **Где:** протокол итерации JS (`Symbol.iterator`, `for...of`), генераторы, async-итераторы, Node streams (`for await (const chunk of stream)`), курсоры БД.

### Mediator

**Посредник:** объекты общаются не напрямую, а через центральный узел — так они не знают друг о друге.

- **Где:** брокер сообщений (api и воркер не знают адресов друг друга, только RabbitMQ), `EventBus` в `@nestjs/cqrs`, глобальный store (Pinia/Redux) между компонентами, диспетчер в чате.
- **Подводный камень:** посредник легко становится God object со всей логикой системы.

## Enterprise- и архитектурные паттерны

### DI / IoC

**Внедрение зависимостей** (dependency injection) и **инверсия управления** (inversion of control): объекты не создают зависимости, их выдаёт контейнер. Подробно — в [SOLID](/basics/solid) (буква D).

```ts
@Injectable()
export class ServersService {
  constructor(
    @InjectRepository(ServerEntity) private readonly servers: Repository<ServerEntity>,
    private readonly rabbit: RabbitService,
  ) {}
}
```

### Repository

**Репозиторий:** коллекция-подобный интерфейс доступа к агрегатам, скрывающий детали хранилища.

- **Где:** `Repository` в TypeORM (`findOneBy`, `save`, `findAndCount`). Чистый вариант — свой интерфейс `ServerRepository` с доменными методами (`findPendingOlderThan`), реализованный поверх TypeORM.
- **Подводный камень:** TypeORM `Repository` — это generic DAO, а не доменный репозиторий; он протекает деталями ORM в сервисы. На малом проекте это нормально, на большом — выделяют свой слой.

### Unit of Work

**Единица работы:** отслеживает изменения объектов в рамках бизнес-операции и фиксирует их одной транзакцией.

```ts
await dataSource.transaction(async (manager) => {
  const server = await manager.save(manager.create(ServerEntity, {/* ... */}));
  await manager.save(manager.create(ServerEventEntity, { serverId: server.id /* ... */ }));
}); // коммит, или откат всего при исключении
```

- **Где:** `EntityManager` внутри `transaction()` в TypeORM, `DbContext` в EF, сессия Hibernate.

### DTO

**Data Transfer Object:** простой объект для передачи данных между слоями/процессами, без поведения.

- **Где:** `CreateServerDto` (вход с валидацией), `ServerDto` (выход для Swagger), типы в `packages/contracts`.
- **Зачем:** развязать формат API от модели хранения: можно переименовать колонку, не ломая клиента.

### Mapper

**Маппер:** преобразует один объект в другой (entity → DTO, DTO → команда).

```ts
export const toServer = (s: ServerEntity): Server => ({
  id: s.id,
  status: s.status,
  ip: s.ip,
  createdAt: s.createdAt.toISOString(),
  /* ... */
});
```

- **Зачем:** никогда не отдавать сущность напрямую — в ней связи, `Date`, а у пользователя — хеш пароля.

### Middleware / Pipeline

**Конвейер:** данные проходят через последовательность шагов-обработчиков. Это Chain of Responsibility, поднятый в архитектуру.

```mermaid
flowchart LR
  R["Request"] --> M["Middleware"] --> G["Guards: JWT, Roles"] --> I1["Interceptors (до)"] --> P["Pipes: ValidationPipe"] --> H["Handler"] --> I2["Interceptors (после)"] --> Res["Response"]
  H -.->|"исключение"| F["Exception filters"] --> Res
```

### Pub/Sub

**Издатель-подписчик:** издатель публикует события в канал, не зная подписчиков; брокер доставляет их всем заинтересованным. Отличие от Observer — посредник (брокер) и обычно межпроцессное взаимодействие.

- **В MiniCloud:** `server.status` в fanout exchange `minicloud.events` — каждый инстанс api получает каждое событие через свою эксклюзивную очередь.

### CQRS

**Command Query Responsibility Segregation:** раздельные модели для записи (команды) и чтения (запросы). Чтение может идти из денормализованной проекции, реплики или поискового индекса.

- **Когда:** чтения и записи сильно различаются по форме и нагрузке (отчёты, поиск, лента).
- **Цена:** две модели, eventual consistency между ними.
- **В MiniCloud:** полноценного CQRS нет. Зачатки — отдельный `SupportService` с QueryBuilder для поиска и отчёта по `GROUP BY`, отдельно от `ServersService` с командами. Следующий шаг — читать отчёты из реплики.

### Event Sourcing

**Источник событий:** состояние не хранится, а вычисляется из журнала всех событий. Журнал — источник правды.

- **Плюсы:** полный аудит, «машина времени», проекции под любые чтения. **Минусы:** сложность, версионирование событий, снапшоты, eventual consistency.
- **Важный нюанс про MiniCloud:** таблица `server_events` — это **журнал аудита** (audit log), а не event sourcing: источник правды — колонка `servers.status`, а события пишутся рядом в той же транзакции. Это хороший ответ на вопрос «у вас event sourcing?».

### Saga

**Сага:** длинная бизнес-транзакция через несколько сервисов как последовательность локальных транзакций; при сбое выполняются **компенсирующие** действия.

```mermaid
sequenceDiagram
  participant O as Orders
  participant B as Billing
  participant P as Provisioning
  O->>B: reserve funds
  B-->>O: reserved
  O->>P: provision server
  P-->>O: failed
  O->>B: release funds (компенсация)
```

- **Хореография** (choreography): сервисы реагируют на события друг друга. **Оркестрация** (orchestration): центральный оркестратор командует шагами.
- **Где:** заказ + оплата + доставка; в облаке — «зарезервировать деньги → создать VM → при сбое вернуть деньги».
- **В MiniCloud:** саги нет — нет биллинга. Перевод сервера в `failed` после трёх попыток — это та точка, где в реальной системе запускалась бы компенсация (возврат резерва).

### Outbox

**Transactional outbox:** решает проблему двойной записи (dual write) «БД + брокер». Сообщение пишется в таблицу `outbox` в той же транзакции, что и данные; отдельный relay публикует его и помечает отправленным.

- **Гарантия:** at-least-once публикация. Потребитель обязан быть идемпотентным.
- **В MiniCloud:** не реализован сознательно, дыра описана в ADR-0001 — подробно в [Легенде](/guide/legend#_7-публикация-после-коммита-и-transactional-outbox) и [Надёжности](/messaging/reliability).

### Circuit Breaker

**Предохранитель:** если зависимость часто падает, перестаём к ней ходить на время, сразу возвращая ошибку или fallback. Состояния: **closed** (всё ок) → **open** (не ходим) → **half-open** (пробный запрос).

```ts
class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  constructor(
    private readonly threshold = 5,
    private readonly cooldownMs = 10_000,
  ) {}

  async call<T>(fn: () => Promise<T>): Promise<T> {
    const open = this.failures >= this.threshold;
    if (open && Date.now() - this.openedAt < this.cooldownMs) throw new Error('Circuit open');
    try {
      const result = await fn(); // в half-open это пробный вызов
      this.failures = 0;
      return result;
    } catch (e) {
      if (++this.failures >= this.threshold) this.openedAt = Date.now();
      throw e;
    }
  }
}
```

- **Где:** вызовы внешних API (платёжки, гипервизор), библиотека `opossum` в Node, service mesh (Istio).
- **В MiniCloud:** нет. Есть `connectWithRetry` и `scheduleReconnect` с экспоненциальной паузой до 30 с в `RabbitService` — это **retry** с backoff, а не предохранитель. Для вызовов настоящего гипервизора из воркера я бы добавил circuit breaker, чтобы при его падении не жечь все три попытки каждого сообщения.

## Антипаттерны

| Антипаттерн                                | Что это                                                                      | Чем плохо                                                                     | Как лечить                                                                                                             |
| ------------------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **God object**                             | Класс, который знает и делает всё (`AppService` на 3000 строк)               | Невозможно понять, тестировать, менять параллельно                            | Разбить по ответственностям и фичам                                                                                    |
| **Спагетти-код**                           | Запутанный поток управления, всё вызывает всё                                | Любое изменение ломает неожиданное                                            | Слои, модули, явные зависимости                                                                                        |
| **Преждевременная оптимизация**            | Оптимизация без замеров                                                      | Сложность без выгоды. Цитата Кнута: «корень всех зол»                         | Сначала профилируй, потом оптимизируй горячее место                                                                    |
| **Golden hammer**                          | Одна технология на всё («везде микросервисы», «везде Redux»)                 | Неподходящий инструмент                                                       | Выбирать под задачу, записывать почему (ADR)                                                                           |
| **Copy-paste programming**                 | Дублирование логики                                                          | Баг чинится в одном месте из пяти                                             | Вынести знание в одно место (DRY)                                                                                      |
| **Magic numbers/strings**                  | `if (status === 3)`, `'minicloud.commands'` по всему коду                    | Непонятно и легко ошибиться                                                   | Константы и enum-ы — как `EXCHANGES` и `QUEUES` в contracts                                                            |
| **Distributed monolith**                   | Микросервисы, которые деплоятся только вместе и ходят друг в друга синхронно | Минусы обоих миров                                                            | Чёткие границы, асинхронность, или честный модульный монолит                                                           |
| **Анемичная модель** (anemic domain model) | Сущности — только данные, вся логика в сервисах                              | Мартин Фаулер считает антипаттерном: логика размазана, инварианты не защищены | **Спорно.** Для CRUD и небольших доменов в Nest это стандарт и норма. Богатая модель окупается при сложных инвариантах |

::: info Про анемичную модель — как ответить на собесе
«В MiniCloud сущности анемичные — это TypeORM-маппинг таблиц, логика в `ServersService`. Для этого размера домена это оправданно. Но ключевой инвариант — правила переходов — я не размазал по сервисам, а вынес в чистую машину состояний в contracts. Если бы домен рос, я бы двигал логику в доменные объекты: например, метод `server.transitionTo(to)`, который сам проверяет переход и порождает событие».
:::

## В MiniCloud

| Паттерн                   | Файл                                                                                                                                                                                                                                                                                 | Как рассказать                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Facade + Adapter          | [apps/api/src/messaging/rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/messaging/rabbit.service.ts)                                                                                                                                                | Скрывает amqplib за `publishCommand` и `statusEvents$`; единственная дверь api в брокер |
| Observer                  | там же, `statusEvents$` — RxJS `Subject`; [servers.controller.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.controller.ts) подписывается через `@Sse`                                                                                            | События из очереди → Subject → фильтр по владельцу → SSE                                |
| State (FSM)               | [server-status.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/server-status.ts)                                                                                                                                                                         | Табличный автомат вместо switch, общий для трёх приложений                              |
| Strategy (табличная)      | [server-command.handler.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.handler.ts) `SIMPLE_STEPS`, [servers.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) `COMMAND_TARGET` | Словарь шагов вместо ветвлений по типу команды                                          |
| Command                   | [messaging.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/messaging.ts) `ServerCommandMessage`                                                                                                                                                          | Команда-сообщение в очереди, переживает рестарт и повторяется                           |
| Chain of Responsibility   | [app.module.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/app.module.ts), [configure-app.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/configure-app.ts)                                                                                     | JWT guard → Roles guard → ValidationPipe → handler → filter                             |
| Builder                   | [support.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/support/support.service.ts), `DocumentBuilder` в `configure-app.ts`                                                                                                                               | QueryBuilder с join и GROUP BY                                                          |
| Factory                   | [client.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/client.ts) `createApiClient`, `NestFactory` в `main.ts`                                                                                                                                         | Фабрика клиента с подменяемыми `fetch` и токенами — удобно для тестов                   |
| Repository + Unit of Work | `servers.service.ts`: `Repository`, `dataSource.transaction`                                                                                                                                                                                                                         | Сервер и событие — одна транзакция                                                      |
| DTO + Mapper              | [server.dto.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/dto/server.dto.ts), [mappers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/mappers.ts)                                                                              | Сущности наружу не уходят                                                               |
| Pub/Sub, Mediator         | fanout `minicloud.events`, RabbitMQ как посредник api ↔ worker                                                                                                                                                                                                                       | api и воркер не знают адресов друг друга                                                |
| Proxy                     | `apps/panel/nginx.conf`, `apps/site/server/api/v1/[...path].ts`; реактивность Vue                                                                                                                                                                                                    | Один origin, без CORS                                                                   |

Чего нет: Outbox, Saga, Circuit Breaker, CQRS, Event Sourcing. На каждый есть готовый ответ «как бы добавил» выше.

## Вопросы на собеседовании

::: details Какие паттерны ты применял?
Назови 4–6 с местом: «Facade над amqplib в RabbitService; Observer через RxJS Subject для SSE; табличный конечный автомат для статусов сервера; Strategy в виде словаря шагов в воркере; Repository и Unit of Work через TypeORM-транзакцию; DTO и мапперы, чтобы сущности не утекали в API».
:::

::: details Что такое Singleton и почему его ругают?
Класс с единственным экземпляром и глобальным доступом. Ругают за скрытую глобальную зависимость: сложно подменить в тестах, неявная связь, проблемы с состоянием. В Nest провайдеры и так синглтоны внутри контейнера, но внедряются через DI — так плюсы остаются, а минусы уходят.
:::

::: details Чем Adapter отличается от Facade?
Adapter приводит **один** существующий интерфейс к **ожидаемому** — для совместимости. Facade даёт **упрощённый** интерфейс к **сложной подсистеме** из многих частей. Адаптер про «подогнать», фасад про «упростить».
:::

::: details Чем Decorator отличается от Proxy?
Структурно одинаковы: обёртка с тем же интерфейсом. Decorator добавляет поведение (логирование, кэш) и их вкладывают слоями. Proxy контролирует доступ к объекту (ленивая загрузка, права, удалённый вызов).
:::

::: details Декораторы в TypeScript — это паттерн Decorator?
Нет. TS-декораторы — синтаксис для метапрограммирования: функции, применяемые к классу, методу, свойству или параметру при объявлении; в Nest они в основном навешивают метаданные. GoF Decorator — оборачивание объекта в рантайме. Ближе всего к паттерну в Nest — interceptors.
:::

::: details Чем Observer отличается от Pub/Sub?
В Observer субъект сам хранит список подписчиков и вызывает их напрямую, обычно в одном процессе. В Pub/Sub между издателем и подписчиками есть брокер или канал, они не знают друг о друге, часто это разные процессы и машины.
:::

::: details Где в Nest Chain of Responsibility?
Конвейер обработки запроса: middleware → guards → interceptors → pipes → handler, а исключения уходят в filters. Каждый элемент может прервать цепочку: guard вернёт `false` или бросит 401/403, pipe бросит 400.
:::

::: details Чем Strategy отличается от State?
Структура похожа: делегирование поведения объекту за интерфейсом. В Strategy вариант выбирает **клиент** извне, и стратегии друг о друге не знают. В State объект **сам** меняет состояние по ходу работы, а состояния знают о переходах.
:::

::: details Что такое Repository и чем он отличается от DAO?
DAO — тонкий слой доступа к таблице (CRUD). Repository — коллекция доменных объектов с методами на языке домена (`findOverdueInvoices`), скрывающая хранилище. TypeORM Repository ближе к generic DAO.
:::

::: details Что такое Unit of Work?
Объект, который собирает все изменения бизнес-операции и фиксирует их атомарно, одной транзакцией. В TypeORM это `EntityManager` внутри `dataSource.transaction()`.
:::

::: details Что такое CQRS и когда он оправдан?
Разделение модели записи и модели чтения. Оправдан, когда чтения и записи сильно различаются: сложные отчёты, поиск, большая нагрузка на чтение. Цена — две модели и eventual consistency. Для CRUD — оверинжиниринг.
:::

::: details Event Sourcing и журнал аудита — одно и то же?
Нет. При event sourcing журнал событий — источник правды, состояние вычисляется из него. Журнал аудита пишется рядом с основным состоянием, которое и есть источник правды. В MiniCloud `server_events` — аудит, а правда — `servers.status`.
:::

::: details Что такое Saga? Хореография или оркестрация?
Распределённая транзакция как цепочка локальных транзакций с компенсациями при сбое. Хореография — сервисы реагируют на события друг друга: просто для 2–3 шагов, но поток сложно увидеть целиком. Оркестрация — центральный координатор: поток явный, но появляется ещё один сервис. Для длинных процессов чаще выбирают оркестрацию.
:::

::: details Зачем нужен Outbox?
Чтобы атомарно изменить данные в БД и опубликовать сообщение. Без него между коммитом и публикацией может упасть процесс — данные есть, сообщения нет. С outbox сообщение пишется в таблицу той же транзакцией, а relay его публикует; доставка at-least-once, потребитель идемпотентен.
:::

::: details Что такое Circuit Breaker и чем отличается от retry?
Retry повторяет упавший вызов, надеясь на временный сбой. Circuit breaker после серии ошибок перестаёт вызывать зависимость на время и быстро возвращает ошибку — защищает и себя (не копятся висящие запросы), и упавший сервис (не добивается нагрузкой). Обычно используют вместе: retry с backoff внутри, предохранитель снаружи.
:::

::: details Анемичная модель — это плохо?
Фаулер называет её антипаттерном: логика в сервисах, сущности — мешки с данными, инварианты не защищены. Но для CRUD-приложений на Nest + TypeORM это норма и прагматичный выбор. Богатая доменная модель окупается при сложных правилах. Компромисс — держать ключевые инварианты в чистых функциях или value objects.
:::

## Шпаргалка

- **Порождающие:** Singleton (провайдеры Nest), Factory (`NestFactory`, `createApiClient`), Abstract Factory (семейства), Builder (QueryBuilder).
- **Структурные:** Adapter (подогнать интерфейс), Facade (упростить подсистему — `RabbitService`), Decorator (добавить поведение — interceptors), Proxy (контроль доступа — Vue reactivity, nginx), Composite (деревья компонентов).
- **Поведенческие:** Strategy (словарь шагов), Observer (RxJS, EventEmitter), Command (сообщения в очереди), Chain (guards → pipes), State (машина статусов), Template Method (lifecycle-хуки), Iterator (`for await`), Mediator (брокер, store).
- **Enterprise:** DI/IoC, Repository, Unit of Work, DTO, Mapper, Pipeline, Pub/Sub, CQRS, Event Sourcing, Saga, Outbox, Circuit Breaker.
- `server_events` — **аудит**, не event sourcing.
- TS-декоратор ≠ GoF Decorator.
- Анемичная модель — спорно: норма для CRUD.

## Почитать

- [refactoring.guru — Паттерны проектирования](https://refactoring.guru/ru/design-patterns) — все GoF с примерами на TS.
- [patterns.dev](https://www.patterns.dev) — паттерны в JS и фронтенде.
- [microservices.io — Patterns](https://microservices.io/patterns/) — Saga, Outbox, CQRS, Circuit Breaker.
- [docs.nestjs.com — Interceptors](https://docs.nestjs.com/interceptors) — Decorator-подобная обёртка в Nest.
- [rxjs.dev — Subject](https://rxjs.dev/guide/subject) — Observer в RxJS.
