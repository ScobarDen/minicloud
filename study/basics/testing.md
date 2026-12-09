# Тестирование

Тесты — это способ менять код без страха. На собеседовании fullstack-разработчика спрашивают пирамиду тестов, разницу между моком и стабом, как тестировать Nest-сервис и React/Vue-компонент и что делать с нестабильными тестами. Хороший ответ всегда с примером «вот как я тестировал вот это».

## Пирамида тестов

```mermaid
flowchart TB
  E2E["E2E: мало, медленно, дорого, ближе всего к пользователю"]
  INT["Интеграционные: модуль + реальная БД/брокер/HTTP"]
  UNIT["Unit: много, быстро, дёшево, изолированно"]
  E2E --- INT --- UNIT
```

| Уровень                          | Что проверяет                                                     | Скорость       | Хрупкость | Инструменты                              |
| -------------------------------- | ----------------------------------------------------------------- | -------------- | --------- | ---------------------------------------- |
| **Unit** (модульные)             | Одну функцию/класс в изоляции, зависимости подменены              | Миллисекунды   | Низкая    | Jest, Vitest                             |
| **Integration** (интеграционные) | Несколько частей вместе: сервис + реальная БД, HTTP-слой + guards | Секунды        | Средняя   | Jest + supertest, testcontainers         |
| **E2E** (сквозные)               | Пользовательский сценарий через всю систему, часто через браузер  | Секунды–минуты | Высокая   | Playwright, Cypress                      |
| **Contract** (контрактные)       | Что потребитель и провайдер API согласны о формате                | Быстро         | Низкая    | Pact, проверка OpenAPI-схемы, общие типы |

Идея пирамиды: много дешёвых тестов внизу, мало дорогих наверху. Альтернатива — **testing trophy** (Кент Доддс): основной упор на интеграционные тесты, потому что они дают больше уверенности на единицу усилий, особенно во фронтенде.

::: warning Подводный камень
«E2E» в разных командах значит разное. В NestJS `*.e2e-spec.ts` — обычно тест HTTP-слоя через supertest (по сути интеграционный), а не браузерный сценарий. На собесе уточняй, что имеешь в виду.
:::

### Контрактные тесты

Проблема: фронт и бэк (или два сервиса) разрабатываются раздельно и расходятся в формате. Решения:

- **Consumer-driven contracts** (Pact): потребитель описывает ожидания, провайдер в своём CI проверяет, что их выполняет.
- **Схема как контракт**: OpenAPI/JSON Schema, проверка ответов на соответствие.
- **Общие типы в монорепо**: ломающее изменение ломает компиляцию клиентов. Это то, что делает `packages/contracts` в MiniCloud — не тест, но та же цель на этапе сборки.

## Тестовые двойники: моки, стабы, спаи, фейки

**Тестовый двойник** (test double) — объект, подменяющий настоящую зависимость в тесте. Термины Жерара Месароша:

| Двойник             | Что делает                                               | Пример                                                                 |
| ------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Dummy**           | Заполняет параметр, не используется                      | `{ provide: AuthService, useValue: {} }`                               |
| **Stub** (заглушка) | Возвращает заготовленные ответы                          | `repo.findOneBy.mockResolvedValue(server)`                             |
| **Spy** (шпион)     | Записывает вызовы, можно проверить после                 | `jest.spyOn(logger, 'warn')`                                           |
| **Mock** (мок)      | Двойник с ожиданиями о вызовах, проверяем взаимодействие | `expect(rabbit.publishCommand).toHaveBeenCalledWith('provision', ...)` |
| **Fake** (фейк)     | Рабочая упрощённая реализация                            | In-memory репозиторий, «таблица» в памяти                              |

```ts
const repo = { findOneBy: jest.fn() }; // stub: что вернуть
repo.findOneBy.mockResolvedValue({ id: 's1', status: 'running' });

const rabbit = { publishCommand: jest.fn() }; // mock: проверим, что вызвали
await service.command(user, 's1', 'stop');
expect(rabbit.publishCommand).toHaveBeenCalledWith('stop', 's1', 'user:u1');

const warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); // spy
```

::: tip Что проверять: состояние или взаимодействие
Проверка **состояния** (state verification: «после вызова сервер в статусе stopping») устойчивее к рефакторингу. Проверка **взаимодействия** (interaction verification: «вызван `publishCommand`») нужна, когда результат — именно побочный эффект: отправка сообщения, письма. Не мокай всё подряд: тест, который проверяет каждый внутренний вызов, ломается при любом рефакторинге.
:::

::: warning Подводный камень
Мок, который не похож на реальность, даёт ложную уверенность. Например, мок `update`, всегда возвращающий `affected: 1`, никогда не проверит ветку гонки. Хороший фейк ведёт себя как настоящий: в MiniCloud фейковый `update` в тесте воркера реально сравнивает статус в `WHERE` с «таблицей» в памяти.
:::

## AAA

**Arrange — Act — Assert** (подготовка — действие — проверка). Один тест — одно поведение; блоки разделены пустой строкой.

```ts
it('returns the existing server for a repeated Idempotency-Key', async () => {
  // Arrange
  const existing = serverRow({ idempotencyKey: 'key-1' });
  serversRepo.findOneBy.mockResolvedValue(existing);

  // Act
  const server = await service.order(customer, { name: 'web-1', planId: 'starter' }, 'key-1');

  // Assert
  expect(server).toBe(existing);
  expect(dataSource.transaction).not.toHaveBeenCalled();
});
```

Синоним из BDD — **Given / When / Then**. Названия тестов — как правила поведения: `provisions once even if the message is delivered twice` читается как спецификация.

## TDD кратко

**Test-Driven Development** — цикл **Red → Green → Refactor**: пишешь падающий тест, минимальный код, чтобы он прошёл, затем рефакторишь при зелёных тестах.

- **Плюсы:** тестируемый дизайн «из коробки», тесты как спецификация, маленькие шаги.
- **Минусы:** медленнее на исследовательских задачах, когда не ясен дизайн.
- **Честный ответ на собесе:** «Строгий TDD применяю для логики с чёткими правилами — машина состояний, расчёты, парсеры. Для UI и интеграций чаще пишу тесты после, но до мержа».

## Покрытие

**Покрытие кода** (code coverage) — доля строк/веток/функций, выполненных тестами.

| Метрика            | Что считает                                      |
| ------------------ | ------------------------------------------------ |
| Statements / Lines | Выполненные инструкции/строки                    |
| Branches           | Пройденные ветки `if`/`?:`/`&&` — самая полезная |
| Functions          | Вызванные функции                                |

```bash
pnpm vitest run --coverage
pnpm jest --coverage
```

::: warning Подводный камень
100% покрытия не значит «нет багов»: тест может выполнить строку и ничего не проверить. Покрытие показывает, что **не** протестировано, а не качество тестов. Разумная цель — 70–80% по веткам для бизнес-логики, а не гонка за цифрой. Качество тестов проверяет **мутационное тестирование** (mutation testing, Stryker): инструмент вносит мелкие изменения в код и смотрит, упадут ли тесты.
:::

## Flaky tests

**Нестабильные тесты** (flaky tests) — проходят или падают без изменений в коде. Убивают доверие к CI: команда начинает перезапускать пайплайн, не глядя.

| Причина                                    | Лечение                                                                                              |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Время и таймеры (`Date.now`, `setTimeout`) | Фейковые таймеры: `jest.useFakeTimers()`, `vi.useFakeTimers()`, инъекция часов                       |
| Случайность (`Math.random`)                | Подменить генератор, зафиксировать seed; в MiniCloud `Simulator` подменяется моком                   |
| Общее состояние между тестами              | `beforeEach` со сбросом, `jest.clearAllMocks()`, изоляция БД (транзакция с откатом, отдельная схема) |
| Порядок выполнения                         | Тесты не должны зависеть друг от друга                                                               |
| Асинхронность без ожидания                 | `await`, `findBy*` в Testing Library вместо `getBy*` для асинхронного UI                             |
| Сеть и внешние сервисы                     | Моки на границе (MSW для HTTP во фронте), testcontainers вместо общего стенда                        |
| Параллельный запуск и общие ресурсы        | Уникальные имена/порты, отдельные БД на воркер тестов                                                |

Процесс: поймал flaky — помечаешь, заводишь задачу и чинишь причину, а не добавляешь `retry` и `sleep(1000)`.

## Jest и NestJS TestingModule

В Nest тестируют через `Test.createTestingModule`: тот же DI-контейнер, что в приложении, но с подменёнными провайдерами.

```ts
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

const moduleRef = await Test.createTestingModule({
  providers: [
    ServersService,
    { provide: getRepositoryToken(ServerEntity), useValue: serversRepo },
    { provide: DataSource, useValue: dataSource },
    { provide: RabbitService, useValue: rabbit },
    { provide: PlansService, useValue: plans },
  ],
}).compile();

const service = moduleRef.get(ServersService);
```

Полезное:

- `getRepositoryToken(Entity)` — токен, под которым `@InjectRepository(Entity)` ищет репозиторий.
- `.overrideProvider(X).useValue(mock)` — подмена в уже собранном модуле (удобно, если импортируешь реальный модуль целиком).
- `.overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })` — отключить guard в тесте контроллера.
- Мок транзакции: `transaction: jest.fn((work) => work(manager))` — колбэк вызывается с фейковым `EntityManager`.

### HTTP-тесты через supertest

```ts
import request from 'supertest';

app = moduleRef.createNestApplication();
configureApp(app); // тот же префикс, версионирование, ValidationPipe, фильтр, что и в проде
await app.init();

await request(app.getHttpServer())
  .post('/api/v1/servers')
  .set('Authorization', `Bearer ${token}`)
  .set('Idempotency-Key', 'order-42')
  .send({ name: 'web-1', planId: 'nano' })
  .expect(202);
```

::: tip Приём из MiniCloud
HTTP-настройка вынесена в функцию `configureApp(app)`, которую вызывают и `main.ts`, и e2e-тест. Поэтому тест проверяет ровно тот конвейер (префикс `/api`, версия `v1`, `ValidationPipe` с `whitelist`, `AllExceptionsFilter`), что работает в проде, а не его копию.
:::

## Vitest

Тест-раннер на базе Vite: API почти совместим с Jest (`describe`, `it`, `expect`, `vi.fn()` вместо `jest.fn()`), но быстрее за счёт нативного ESM и использует конфиг Vite (алиасы, плагины Vue/React).

|                 | Jest                                        | Vitest                                      |
| --------------- | ------------------------------------------- | ------------------------------------------- |
| ESM и TS        | Через ts-jest или babel, ESM — с оговорками | Нативно, через Vite                         |
| Конфиг          | Свой                                        | Общий с Vite                                |
| Скорость        | Хорошая                                     | Быстрее, особенно watch                     |
| Где в MiniCloud | api, worker (Nest-экосистема на Jest)       | contracts, api-client, panel, site, support |

```ts
import { describe, expect, it, vi } from 'vitest';

it('refreshes the token once and replays the request after 401', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json(401, { statusCode: 401, message: 'expired' }))
    .mockResolvedValueOnce(json(200, []));
  const client = createApiClient({
    fetch: fetchMock,
    getAccessToken: () => 'old',
    refreshAccessToken: async () => 'new',
  });

  await expect(client.plans.list()).resolves.toEqual([]);
});
```

Обрати внимание на дизайн: `createApiClient` принимает `fetch` параметром — это DI на уровне функции, поэтому тесту не нужно мокать глобальный `fetch`.

## Testing Library: React и Vue

Принцип Testing Library: **тестируй так, как пользуется пользователь** — ищи элементы по роли и тексту, а не по классам и внутреннему состоянию.

| Запрос                                                | Когда                                                    |
| ----------------------------------------------------- | -------------------------------------------------------- |
| `getByRole('button', { name: 'Retry provisioning' })` | Приоритет №1: доступность + устойчивость                 |
| `getByLabelText`, `getByText`                         | Формы и текст                                            |
| `queryBy*`                                            | Проверить **отсутствие** (возвращает `null`, не бросает) |
| `findBy*`                                             | Дождаться асинхронного появления (возвращает промис)     |
| `getByTestId`                                         | Последний вариант                                        |

```tsx
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

it('is shown for a failed server and calls onRetry', () => {
  const onRetry = vi.fn();
  render(<RetryButton server={server} pending={false} onRetry={onRetry} />);
  fireEvent.click(screen.getByRole('button', { name: 'Retry provisioning' }));
  expect(onRetry).toHaveBeenCalledOnce();
});

it('is hidden for any other status', () => {
  render(
    <RetryButton server={{ ...server, status: 'running' }} pending={false} onRetry={() => {}} />,
  );
  expect(screen.queryByRole('button')).toBeNull();
});
```

Для Vue — `@testing-library/vue` или официальный `@vue/test-utils` (`mount`, `wrapper.text()`, `wrapper.classes()`); в MiniCloud используется второй. Компонентам, которым нужны плагины (i18n, Pinia, router), их передают через `global.plugins`.

```ts
const wrapper = mount(StatusBadge, {
  props: { status: 'running' },
  global: { plugins: [createAppI18n('ru')] },
});
expect(wrapper.classes()).toContain('status-badge--running');
```

Stores Pinia тестируются без компонентов: `setActivePinia(createPinia())` в `beforeEach`, затем вызываешь actions и проверяешь state.

::: info userEvent vs fireEvent
`fireEvent` диспатчит одно DOM-событие. `@testing-library/user-event` имитирует действия пользователя целиком (фокус, нажатия клавиш, ввод по символам) и ближе к реальности. Для форм предпочтительнее `user-event`.
:::

## Тестовые базы данных и testcontainers

Моки БД не поймают ошибки SQL, неверные индексы, поведение транзакций и особенности MySQL (`DECIMAL` строкой, `ER_DUP_ENTRY`). Для этого нужны интеграционные тесты с настоящей БД.

| Подход                        | Плюсы                                             | Минусы                                                 |
| ----------------------------- | ------------------------------------------------- | ------------------------------------------------------ |
| SQLite in-memory вместо MySQL | Быстро                                            | Другой диалект, другие блокировки — ложная уверенность |
| Общая тестовая БД на стенде   | Просто                                            | Тесты мешают друг другу, flaky                         |
| **Testcontainers**            | Настоящий MySQL/RabbitMQ в Docker на время тестов | Нужен Docker в CI, старт контейнера — секунды          |

```ts
import { MySqlContainer } from '@testcontainers/mysql';

let container: StartedMySqlContainer;
let dataSource: DataSource;

beforeAll(async () => {
  container = await new MySqlContainer('mysql:8.4').start();
  dataSource = new DataSource({
    type: 'mysql',
    url: container.getConnectionUri(),
    entities: [ServerEntity, ServerEventEntity],
    migrations: ['src/database/migrations/*.ts'],
  });
  await dataSource.initialize();
  await dataSource.runMigrations(); // та же схема, что в проде
}, 60_000);

afterAll(async () => {
  await dataSource.destroy();
  await container.stop();
});
```

Изоляция между тестами: оборачивать каждый тест в транзакцию с откатом, чистить таблицы `TRUNCATE` в `beforeEach` или создавать отдельную схему на тест-воркер.

## В MiniCloud

- [servers.service.spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.spec.ts) — unit-тесты сервиса на Jest с `Test.createTestingModule`: репозитории, `DataSource` и RabbitMQ — моки; мок транзакции вызывает колбэк с фейковым `EntityManager`. Проверяет идемпотентность (повторный ключ не открывает транзакцию и не публикует команду), 409 на `pending → stopping`, аргументы compare-and-set `update`, 404 для чужого сервера.
- [server-command.consumer.spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.spec.ts) — лучший тест проекта: консьюмер и обработчик вместе на моке AMQP-канала и **фейке** «таблицы», где `update` реально сравнивает статус. Сценарии: двойная доставка создаёт сервер один раз и даёт два ack; ретрай публикует копию с `x-attempt + 1`; после последней попытки — `failed` и `nack(false, false)`; не-JSON — сразу в DLQ.
- [app.e2e-spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/test/app.e2e-spec.ts) — HTTP-тесты на supertest с настоящими глобальными guards, pipes и фильтром через `configureApp()`; JWT подписывается настоящим `JwtService`. Проверяет, что health публичный и без версии, 400 с единым форматом ошибки, 401 без токена, 202 и проброс `Idempotency-Key`.
- [auth.service.spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/auth/auth.service.spec.ts) — unit-тесты выдачи и проверки токенов.
- [server-status.test.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/contracts/src/server-status.test.ts) — Vitest-тест машины состояний: happy path, удаление из любого живого статуса в цикле, запрет перескока шагов.
- [client.test.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/client.test.ts) — обновление токена после 401 и повтор запроса, разбор `ApiError`, заголовок `Idempotency-Key`; `fetch` внедряется параметром.
- [RetryButton.test.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/components/RetryButton.test.tsx) — Testing Library React: `getByRole` и `queryByRole` для показа/скрытия кнопки.
- [StatusBadge.test.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/components/StatusBadge.test.ts) и [servers.test.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/servers.test.ts) — `@vue/test-utils` с плагином i18n и тест Pinia store без компонента.
- [schemas.test.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/schemas.test.ts), [format.test.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/site/utils/format.test.ts) — чистые функции и zod-схемы.

Чего нет: интеграционных тестов с реальными MySQL и RabbitMQ (их роль сейчас играет ручной сквозной прогон в Docker), браузерных E2E и замера покрытия в CI. Что бы добавил: testcontainers для `ServersService` (проверить гонку с `ER_DUP_ENTRY` на настоящем уникальном индексе) и для топологии RabbitMQ (сообщение реально доходит до DLQ), один Playwright-сценарий «заказать сервер и дождаться running».

## Вопросы на собеседовании

::: details Что такое пирамида тестов?
Много быстрых и дешёвых unit-тестов внизу, меньше интеграционных в середине и немного медленных E2E наверху. Чем выше, тем больше уверенности на тест, но тем дороже и хрупче. Альтернативный взгляд — testing trophy с упором на интеграционные тесты.
:::

::: details Чем unit-тест отличается от интеграционного?
Unit проверяет одну единицу в изоляции, зависимости подменены — быстро и точно указывает на проблему. Интеграционный проверяет, что части работают вместе: сервис с реальной БД, HTTP-слой с guards и pipes. Ловит ошибки на стыках, которые моки скрывают.
:::

::: details Чем мок отличается от стаба?
Стаб возвращает заготовленные данные, чтобы код мог выполниться, — по нему не проверяют вызовы. Мок проверяет взаимодействие: что его вызвали, сколько раз и с какими аргументами. Фейк — рабочая упрощённая реализация, например репозиторий в памяти.
:::

::: details Как тестировать сервис NestJS?
Через `Test.createTestingModule`: регистрирую сервис и подменяю его зависимости через `{ provide: Token, useValue: mock }`; для репозиториев — `getRepositoryToken(Entity)`. Получаю сервис через `moduleRef.get()` и проверяю поведение. Для HTTP-слоя — `createNestApplication()` и supertest.
:::

::: details Как замокать транзакцию TypeORM?
Подменяю `DataSource` объектом, у которого `transaction` — функция, вызывающая колбэк с фейковым `EntityManager`: `transaction: jest.fn((work) => work(manager))`. У `manager` мокаю `create`, `save`, `update`. Так проверяется логика внутри транзакции без БД. Саму атомарность это не проверяет — для неё нужен интеграционный тест.
:::

::: details Как протестировать, что обработчик сообщений идемпотентен?
Подать одно и то же сообщение дважды и проверить, что побочный эффект случился один раз, а оба сообщения подтверждены. В MiniCloud: фейковый `update` ведёт себя как `UPDATE ... WHERE status = ?`, симулятор вызывается один раз, в истории ровно два события, два ack и ни одного nack.
:::

::: details Что такое AAA?
Arrange — Act — Assert: подготовить данные и двойники, выполнить действие, проверить результат. Делает тесты однородными и читаемыми. Один тест — одно поведение.
:::

::: details Что такое TDD и применяешь ли ты его?
Цикл red → green → refactor: сначала падающий тест, потом минимальный код, потом рефакторинг. Хорошо работает для логики с чёткими правилами — машины состояний, расчётов. Для исследовательских задач и UI чаще пишу тесты после реализации, но до мержа.
:::

::: details 100% покрытия — это хорошо?
Это метрика того, что выполнилось, а не того, что проверено. Можно иметь 100% и тесты без ассертов. Покрытие полезно, чтобы найти непокрытые ветки; качество тестов лучше оценивает мутационное тестирование. Разумная цель — высокое покрытие веток бизнес-логики, а не всего подряд.
:::

::: details Что такое flaky-тесты и как с ними бороться?
Тесты, которые нестабильно падают без изменений кода. Причины: время, случайность, общее состояние, порядок тестов, необработанная асинхронность, внешние сервисы. Лечение: фейковые таймеры, инъекция часов и генератора, сброс состояния в `beforeEach`, изоляция БД, `findBy*` для асинхронного UI. Не `sleep` и не автоповтор.
:::

::: details Jest или Vitest?
API почти одинаковый. Vitest быстрее и нативно работает с ESM и TS через Vite, поэтому естественен для Vue/React/Vite-проектов. Jest — стандарт в экосистеме NestJS. В MiniCloud так и разделено: Jest в api и воркере, Vitest во фронтах и общих пакетах.
:::

::: details Что такое Testing Library и чем она лучше enzyme-подхода?
Библиотека, которая заставляет тестировать компонент так, как с ним работает пользователь: по ролям, лейблам и тексту, а не по внутреннему состоянию и классам. Тесты устойчивы к рефакторингу и попутно проверяют доступность.
:::

::: details Чем getBy, queryBy и findBy отличаются?
`getBy` бросает ошибку, если элемента нет. `queryBy` возвращает `null` — для проверки отсутствия. `findBy` возвращает промис и ждёт появления элемента — для асинхронного UI.
:::

::: details Как тестировать код, работающий с БД?
Логику — unit-тестами с моками. Запросы, транзакции, индексы и миграции — интеграционными тестами против настоящей БД того же движка и версии, лучше через testcontainers. Не SQLite вместо MySQL: другой диалект и другие блокировки. Изоляция — транзакция с откатом или очистка таблиц между тестами.
:::

::: details Что такое контрактное тестирование?
Проверка, что потребитель и провайдер API согласны о формате. Consumer-driven contracts (Pact): потребитель фиксирует ожидания, провайдер проверяет их в своём CI. В монорепо роль контракта частично выполняют общие типы: ломающее изменение API ломает сборку клиентов.
:::

::: details Как тестировать код со временем и таймерами?
Фейковыми таймерами (`jest.useFakeTimers()`, `vi.useFakeTimers()`) и продвижением времени вручную, или инъекцией часов как зависимости. Никаких реальных `setTimeout` в тестах — это медленно и нестабильно.
:::

## Шпаргалка

- **Пирамида:** unit (много) → integration → E2E (мало). Trophy — упор на интеграционные.
- **Двойники:** dummy, stub (ответы), spy (запись вызовов), mock (ожидания), fake (рабочая упрощённая реализация).
- **AAA** = Arrange/Act/Assert = Given/When/Then.
- **TDD:** red → green → refactor.
- **Покрытие** показывает непокрытое, а не качество; ветки важнее строк; мутационное тестирование.
- **Flaky:** время, случайность, общее состояние, асинхронность, сеть → фейковые таймеры, сброс, изоляция.
- **Nest:** `Test.createTestingModule`, `getRepositoryToken`, `overrideProvider`, supertest + общий `configureApp`.
- **Testing Library:** `getByRole` в приоритете; `queryBy` для отсутствия, `findBy` для асинхронного.
- **БД:** настоящий MySQL через testcontainers, не SQLite.
- **В MiniCloud:** Jest (api, worker), Vitest (пакеты, фронты), supertest, Testing Library React, `@vue/test-utils`; нет testcontainers и Playwright.

## Почитать

- [docs.nestjs.com — Testing](https://docs.nestjs.com/fundamentals/testing) — TestingModule, override, e2e.
- [jestjs.io](https://jestjs.io/docs/getting-started) — Jest.
- [vitest.dev](https://vitest.dev/guide/) — Vitest.
- [testing-library.com](https://testing-library.com/docs/) — принципы и приоритет запросов.
- [testcontainers.com](https://testcontainers.com/) — testcontainers для Node и других языков.
