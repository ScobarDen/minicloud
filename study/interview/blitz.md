# Блиц: 150 вопросов

Быстрое повторение всего учебника за вечер перед собеседованием. Ответ — так, как сказал бы вслух за 15–30 секунд. Не помнишь ответ — открой ссылку на раздел. Если путаешься больше чем в трёх вопросах раздела — перечитай раздел целиком.

::: tip Как пользоваться
Сначала прочитай вопрос и ответь вслух, потом раскрой. Отмечай на бумажке номера, где споткнулся, и пройди их ещё раз утром.
:::

## Основы

::: details 1. Назови четыре принципа ООП.
Инкапсуляция (скрываем состояние за методами), наследование (переиспользуем поведение родителя), полиморфизм (один интерфейс — разные реализации), абстракция (выделяем существенное). → [ООП](/basics/oop)
:::

::: details 2. Что значит каждая буква SOLID?
Single Responsibility, Open/Closed, Liskov Substitution, Interface Segregation, Dependency Inversion. Чаще всего спрашивают SRP и DIP: в NestJS DIP — это DI-контейнер и зависимость от абстракций. → [SOLID](/basics/solid)
:::

::: details 3. Композиция или наследование?
По умолчанию композиция: она гибче и не создаёт хрупких иерархий. Наследование — когда действительно есть отношение «является» и подкласс не нарушает контракт родителя (LSP). → [ООП](/basics/oop)
:::

::: details 4. Какие паттерны ты используешь в повседневной работе?
Singleton (провайдеры Nest по умолчанию), Factory, Strategy, Observer (RxJS, EventEmitter), Decorator (декораторы Nest), Adapter, Repository (TypeORM). Важно не название, а какую проблему паттерн решает. → [Паттерны](/basics/patterns)
:::

::: details 5. Монолит или микросервисы?
Начинать с модульного монолита; делить, когда части надо масштабировать или деплоить независимо или их ведут разные команды. Микросервисы платят сетью, распределёнными транзакциями и сложностью эксплуатации. MiniCloud — api и worker разделены именно из-за разного масштабирования. → [Архитектура](/basics/architecture)
:::

::: details 6. Что такое O-большое и какова сложность поиска в хеш-таблице и в отсортированном массиве?
Оценка роста времени/памяти от размера входа в худшем случае. Хеш-таблица — O(1) в среднем, бинарный поиск в отсортированном массиве — O(log n), линейный поиск — O(n). → [Алгоритмы](/basics/algorithms)
:::

::: details 7. Чем unit-тест отличается от интеграционного и e2e?
Unit — одна единица с замоканными зависимостями, быстро. Интеграционный — несколько настоящих компонентов вместе (код + БД). E2e — система целиком через внешний интерфейс. Пирамида: много unit, меньше интеграционных, мало e2e. → [Тестирование](/basics/testing)
:::

::: details 8. Что такое мок, стаб и спай?
Стаб возвращает заготовленные ответы. Мок ещё и проверяет, как его вызвали. Спай оборачивает настоящую функцию и записывает вызовы. В jest всё это делает `jest.fn()` / `jest.spyOn()`. → [Тестирование](/basics/testing)
:::

## JavaScript

::: details 9. Что такое замыкание?
Функция вместе с лексическим окружением, в котором она создана: она помнит переменные внешней функции даже после её завершения. На замыканиях построены debounce, мемоизация, приватное состояние модулей. → [JavaScript](/lang/javascript)
:::

::: details 10. var, let, const — в чём разница?
`var` — функциональная область видимости, всплывает с `undefined`. `let`/`const` — блочная область, всплывают, но до объявления в «временной мёртвой зоне» (TDZ). `const` запрещает переприсваивание, но не мутацию объекта. → [JavaScript](/lang/javascript)
:::

::: details 11. Как определяется this?
По способу вызова: метод объекта — объект; обычный вызов — `undefined` в strict mode; `new` — новый объект; `call/apply/bind` — явно переданный. Стрелочные функции своего `this` не имеют и берут его из внешней области. → [JavaScript](/lang/javascript)
:::

::: details 12. Что такое прототипное наследование?
У каждого объекта есть ссылка `[[Prototype]]`; если свойства нет в объекте, поиск идёт по цепочке прототипов. `class` — синтаксический сахар над этим механизмом. → [JavaScript](/lang/javascript)
:::

::: details 13. == или ===?
`===` сравнивает без приведения типов, `==` приводит типы по запутанным правилам (`'0' == false` — true). Используй `===`; единственное идиоматичное исключение — `x == null`, ловит и `null`, и `undefined`. → [JavaScript](/lang/javascript)
:::

::: details 14. Какие есть примитивные типы?
string, number, bigint, boolean, undefined, null, symbol. Всё остальное — объекты. `typeof null === 'object'` — историческая ошибка. → [JavaScript](/lang/javascript)
:::

::: details 15. Как работает event loop?
Выполняется синхронный код со стека, затем **все** микрозадачи (промисы, `queueMicrotask`), затем одна макрозадача (таймер, I/O), снова все микрозадачи, рендер в браузере, и по кругу. Поэтому `Promise.then` выполнится раньше `setTimeout(fn, 0)`. → [Асинхронность](/lang/async)
:::

::: details 16. Чем отличаются Promise.all, allSettled, race и any?
`all` — ждёт все, падает на первой ошибке. `allSettled` — ждёт все и возвращает статусы. `race` — первый завершившийся (успех или ошибка). `any` — первый успешный, падает, только если упали все. → [Асинхронность](/lang/async)
:::

::: details 17. Что такое async/await под капотом?
Синтаксис над промисами: `async` функция всегда возвращает промис, `await` приостанавливает её и продолжает в микрозадаче, когда промис разрешится. Ошибки ловятся обычным try/catch. → [Асинхронность](/lang/async)
:::

::: details 18. Как сделать запросы параллельно, а не последовательно?
Не `await` в цикле, а запустить все промисы и ждать `Promise.all`. Если запросов много — ограничить параллелизм (pLimit), чтобы не положить сервер. → [Асинхронность](/lang/async)
:::

::: details 19. Что будет с необработанным отклонённым промисом?
В браузере — событие `unhandledrejection` и ошибка в консоли. В Node с 15-й версии процесс падает. Всегда `catch` или `await` в try. → [Асинхронность](/lang/async)
:::

::: details 20. Map или объект? Set или массив?
Map — ключи любого типа, порядок вставки, `size`, нет конфликтов с прототипом; лучше для частых добавлений/удалений. Set — уникальные значения с проверкой `has` за O(1) вместо `includes` за O(n). → [JavaScript](/lang/javascript)
:::

::: details 21. Как глубоко скопировать объект?
`structuredClone(obj)` — встроенный способ, поддерживает Map, Set, Date, циклические ссылки, но не функции и классы. `JSON.parse(JSON.stringify())` теряет Date, undefined, функции. Spread `{...obj}` — только поверхностная копия. → [JavaScript](/lang/javascript)
:::

## TypeScript

::: details 22. type или interface?
Оба описывают формы объектов. `interface` можно расширять через declaration merging и `extends`; `type` умеет объединения, пересечения, условные и mapped-типы. В MiniCloud контракты — interface, а `ServerStatus` — type из union. → [TypeScript](/lang/typescript)
:::

::: details 23. any, unknown, never — разница?
`any` выключает проверку типов. `unknown` — «что угодно, но сначала сузь тип», безопасная альтернатива. `never` — значения не бывает: функция, которая всегда бросает, или исчерпанный switch. → [TypeScript](/lang/typescript)
:::

::: details 24. Что такое дженерики и зачем ограничения extends?
Параметры типа: функция или класс работают с разными типами, сохраняя связь между входом и выходом. `T extends { id: string }` ограничивает, что можно передать. Пример: `Page<T>` в contracts MiniCloud. → [TypeScript](/lang/typescript)
:::

::: details 25. Что такое сужение типов (narrowing)?
Уточнение типа внутри ветки по проверке: `typeof`, `instanceof`, `in`, проверка дискриминанта, пользовательские type guards `x is Foo`. → [TypeScript](/lang/typescript)
:::

::: details 26. Что такое discriminated union?
Объединение типов с общим литеральным полем (`type: 'provision' | 'start'`), по которому TS сужает тип в switch. С проверкой `never` в default компилятор ловит необработанные варианты. → [TypeScript](/lang/typescript)
:::

::: details 27. Назови utility types, которыми пользуешься.
`Partial`, `Required`, `Readonly`, `Pick`, `Omit`, `Record`, `Exclude`, `Extract`, `ReturnType`, `Parameters`, `Awaited`, `NonNullable`. В MiniCloud `Exclude` задаёт `UserCommand`, а `Record` — таблицу переходов статусов. → [Продвинутый TypeScript](/lang/typescript-advanced)
:::

::: details 28. Что делают as const и satisfies?
`as const` делает литералы максимально узкими и readonly — так из массива `SERVER_STATUSES` выводится union-тип статусов. `satisfies` проверяет, что значение соответствует типу, не расширяя его выведенный тип. → [Продвинутый TypeScript](/lang/typescript-advanced)
:::

::: details 29. Что такое mapped и conditional types?
Mapped — тип, построенный перебором ключей: `{ [K in keyof T]: ... }`. Conditional — `T extends U ? X : Y`, с `infer` для извлечения части типа. На них написаны все utility types. → [Продвинутый TypeScript](/lang/typescript-advanced)
:::

::: details 30. Существуют ли типы TS в рантайме?
Нет, они стираются при компиляции. Поэтому входящие данные валидируют в рантайме: class-validator в Nest, zod в support-консоли MiniCloud. → [TypeScript](/lang/typescript)
:::

## Node.js

::: details 31. Почему Node однопоточный, но держит тысячи соединений?
JavaScript выполняется в одном потоке, а I/O неблокирующий: сеть через epoll/kqueue в libuv, файлы и crypto — в пуле потоков libuv. Пока ждём ответа БД, поток обслуживает другие запросы. → [Node.js](/backend/node)
:::

::: details 32. Назови фазы event loop в Node.
timers → pending callbacks → poll (I/O) → check (`setImmediate`) → close callbacks. Между фазами — микрозадачи, а `process.nextTick` выполняется ещё раньше промисов. → [Node.js](/backend/node)
:::

::: details 33. Что блокирует event loop и как этого избежать?
Тяжёлые синхронные вычисления, `JSON.parse` огромных строк, синхронные `fs.*Sync`, плохие регулярки. Решения: worker_threads, вынести в отдельный сервис/очередь, разбить работу на куски. → [Node.js](/backend/node)
:::

::: details 34. Что такое streams и backpressure?
Потоки обрабатывают данные по кускам, не загружая всё в память. Backpressure — механизм, когда медленный потребитель сигналит источнику притормозить (`write` вернул false → ждать `drain`). `pipeline()` делает это и обработку ошибок за тебя. → [Node.js](/backend/node)
:::

::: details 35. CommonJS или ES-модули?
CJS — `require`, синхронная загрузка, `module.exports`. ESM — `import/export`, статический анализ, top-level await, стандарт. Общие пакеты MiniCloud собираются tsup сразу в оба формата, потому что их едят и Nest (CJS), и Vite (ESM). → [Node.js](/backend/node)
:::

::: details 36. worker_threads, cluster и child_process — разница?
`worker_threads` — потоки в одном процессе для CPU-задач, можно делить память. `cluster` — несколько процессов с одним портом для масштабирования HTTP по ядрам. `child_process` — запуск внешних программ. В контейнерах чаще масштабируют количеством контейнеров, а не cluster. → [Node.js](/backend/node)
:::

::: details 37. Как правильно завершать Node-процесс?
Graceful shutdown по SIGTERM: перестать принимать запросы, дождаться текущих, закрыть соединения с БД и брокером, выйти. В Nest — `app.enableShutdownHooks()`, как в api и worker MiniCloud. → [Node.js](/backend/node)
:::

::: details 38. Как найти утечку памяти в Node?
Смотреть рост `heapUsed` во времени, снять heap snapshot (`--inspect` + Chrome DevTools) и сравнить два снимка. Частые причины — растущие глобальные кэши без лимита, неотписанные слушатели событий, замыкания на большие объекты. → [Node.js](/backend/node)
:::

## HTTP и API

::: details 39. Какие HTTP-методы идемпотентны и какие безопасны?
Безопасны (не меняют состояние): GET, HEAD, OPTIONS. Идемпотентны (повтор даёт тот же результат): они же плюс PUT и DELETE. POST и PATCH — нет, поэтому POST заказа в MiniCloud защищён `Idempotency-Key`. → [HTTP](/backend/http)
:::

::: details 40. 401 или 403?
401 Unauthorized — не аутентифицирован (нет или плохой токен). 403 Forbidden — аутентифицирован, но нет прав. В MiniCloud клиент на `/support/*` получает 403, а на чужой сервер — 404, чтобы не раскрывать его существование. → [HTTP](/backend/http)
:::

::: details 41. Когда 201, а когда 202?
201 Created — ресурс создан и готов. 202 Accepted — запрос принят, работа идёт асинхронно. `POST /servers` в MiniCloud отвечает 202: строка есть, а сервер ещё создаётся. → [Проектирование API](/backend/api-design)
:::

::: details 42. Что означают 409 и 422?
409 Conflict — запрос корректен, но конфликтует с текущим состоянием ресурса (stop для pending сервера в MiniCloud). 422 Unprocessable Entity — синтаксис верный, но данные не проходят бизнес-валидацию; многие API, включая MiniCloud, используют для валидации 400. → [HTTP](/backend/http)
:::

::: details 43. Что такое REST?
Архитектурный стиль: ресурсы с URL, стандартные методы HTTP, stateless-запросы, представления в JSON, коды статусов по смыслу. Не путать с «любым JSON по HTTP». → [Проектирование API](/backend/api-design)
:::

::: details 44. Как версионировать API?
В пути (`/api/v1`), в заголовке или query. MiniCloud — в пути (ADR-0005): видно в логах и Swagger, прокси маршрутизируют тривиально. Добавляющие изменения остаются в v1, ломающие — в v2 рядом. → [Проектирование API](/backend/api-design)
:::

::: details 45. Offset или cursor пагинация?
Offset (`page/limit`) — можно прыгнуть на страницу N, но дорого на глубоких страницах и строки «съезжают» при вставках. Cursor — стабильно и за постоянную цену, но только «дальше/назад». MiniCloud использует page/limit, для лент — курсор. → [Проектирование API](/backend/api-design)
:::

::: details 46. Что такое CORS и почему в MiniCloud он не нужен в Docker?
Браузерная политика: JS с одного origin может читать ответы другого origin, только если тот разрешил заголовками `Access-Control-Allow-*`; для «непростых» запросов есть preflight OPTIONS. В MiniCloud nginx проксирует `/api` с того же origin, поэтому запросы same-origin. → [HTTP](/backend/http)
:::

::: details 47. Чем HTTP/2 лучше HTTP/1.1?
Мультиплексирование многих запросов в одном TCP-соединении, бинарный формат, сжатие заголовков HPACK. HTTP/3 идёт поверх QUIC (UDP) и убирает head-of-line blocking на уровне TCP. → [HTTP](/backend/http)
:::

::: details 48. SSE, WebSocket или polling?
Polling — просто, но задержка и лишние запросы. SSE — односторонний поток сервер→клиент поверх обычного HTTP с автопереподключением. WebSocket — двусторонний канал. В MiniCloud SSE для статусов (ADR-0007), polling в консоли поддержки. → [HTTP](/backend/http)
:::

## Безопасность

::: details 49. Как устроен JWT?
Три части в base64url: header, payload, signature. Подпись гарантирует целостность, но payload не шифрован — секреты туда не кладут. Сервер проверяет подпись и `exp` без похода в БД. → [Аутентификация и безопасность](/backend/auth-security)
:::

::: details 50. Зачем access и refresh токены?
Access короткий (15 минут в MiniCloud) и шлётся с каждым запросом — утечка ограничена по времени. Refresh длинный и используется только для получения новой пары. Его стоит хранить на сервере и ротировать, чтобы можно было отозвать. → [Аутентификация и безопасность](/backend/auth-security)
:::

::: details 51. Где хранить токен в браузере?
localStorage — просто, но доступен любому JS (XSS). httpOnly Secure SameSite cookie — недоступен JS, но нужна защита от CSRF. MiniCloud хранит в localStorage — компромисс учебного проекта. → [Аутентификация и безопасность](/backend/auth-security)
:::

::: details 52. Что такое XSS и как защищаться?
Внедрение чужого JS на страницу. Защита: экранирование вывода (Vue и React делают по умолчанию), не использовать `v-html`/`dangerouslySetInnerHTML` с пользовательскими данными, Content-Security-Policy, httpOnly cookies. → [Аутентификация и безопасность](/backend/auth-security)
:::

::: details 53. Что такое CSRF?
Чужой сайт заставляет браузер пользователя отправить запрос с его cookie. Защита: SameSite cookie, CSRF-токен, проверка Origin. Если авторизация через заголовок Authorization, как в MiniCloud, CSRF не страшен. → [Аутентификация и безопасность](/backend/auth-security)
:::

::: details 54. Как хранить пароли?
Медленным адаптивным хешем с солью: bcrypt, scrypt, argon2. Никогда не MD5/SHA без соли и не обратимое шифрование. MiniCloud — bcryptjs с 10 раундами. → [Аутентификация и безопасность](/backend/auth-security)
:::

::: details 55. Как защититься от SQL-инъекций?
Параметризованные запросы, а не конкатенация строк. TypeORM подставляет параметры (`:q` в QueryBuilder MiniCloud). Отдельно — валидация входа и минимальные права пользователя БД. → [Аутентификация и безопасность](/backend/auth-security)
:::

## NestJS

::: details 56. Из чего состоит приложение NestJS?
Модули группируют провайдеры и контроллеры; контроллеры принимают запросы; провайдеры (сервисы) содержат логику и внедряются через DI. Корневой модуль собирает всё. → [NestJS](/backend/nestjs)
:::

::: details 57. Как работает DI в Nest?
Контейнер по метаданным конструктора (через `reflect-metadata`) создаёт зависимости и внедряет их. По умолчанию провайдеры — синглтоны в пределах приложения; есть scope REQUEST и TRANSIENT. → [NestJS](/backend/nestjs)
:::

::: details 58. В каком порядке выполняются middleware, guards, interceptors, pipes, filters?
Middleware → guards → interceptors (до) → pipes → handler → interceptors (после) → exception filters при ошибке. → [NestJS](/backend/nestjs)
:::

::: details 59. Для чего guard, а для чего pipe?
Guard решает, пускать ли запрос (аутентификация, роли) — `JwtAuthGuard` и `RolesGuard` в MiniCloud. Pipe трансформирует и валидирует входные данные — глобальный `ValidationPipe` и `ParseUUIDPipe`. → [NestJS](/backend/nestjs)
:::

::: details 60. Что делает ValidationPipe с whitelist и forbidNonWhitelisted?
Превращает тело в экземпляр DTO и проверяет декораторы class-validator. `whitelist` вырезает поля без декораторов, `forbidNonWhitelisted` отвечает 400 на лишние поля, `transform` приводит типы. Так настроено в `configure-app.ts`. → [NestJS](/backend/nestjs)
:::

::: details 61. Как сделать все маршруты защищёнными по умолчанию?
Зарегистрировать guard глобально через `APP_GUARD` и пометить исключения декоратором вроде `@Public()`, который guard читает через `Reflector`. Ровно так сделано в MiniCloud. → [NestJS](/backend/nestjs)
:::

::: details 62. Что такое exception filter?
Перехватывает исключения и формирует ответ. В MiniCloud один глобальный `AllExceptionsFilter` приводит любую ошибку к единой форме `ApiError` и превращает нарушение машины состояний в 409. → [NestJS](/backend/nestjs)
:::

::: details 63. Какие lifecycle-хуки есть в Nest?
`OnModuleInit`, `OnApplicationBootstrap`, `OnModuleDestroy`, `BeforeApplicationShutdown`, `OnApplicationShutdown`. В воркере MiniCloud потребитель стартует в `OnApplicationBootstrap`, когда соединение с RabbitMQ уже готово в `OnModuleInit`. → [NestJS](/backend/nestjs)
:::

::: details 64. Что такое standalone-приложение Nest?
`NestFactory.createApplicationContext()` — DI и хуки без HTTP-сервера. Так сделан worker MiniCloud: модули и провайдеры есть, порт никто не слушает. → [NestJS](/backend/nestjs)
:::

## SQL, индексы, транзакции

::: details 65. Чем отличаются INNER, LEFT и FULL JOIN?
INNER — только совпавшие строки обеих таблиц. LEFT — все строки левой, справа NULL при отсутствии пары. FULL — все строки обеих (в MySQL нет, эмулируют через UNION). → [SQL](/data/sql)
:::

::: details 66. WHERE или HAVING?
WHERE фильтрует строки до группировки, HAVING — группы после `GROUP BY` и может использовать агрегаты. Порядок выполнения: FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY → LIMIT. → [SQL](/data/sql)
:::

::: details 67. Что такое нормализация?
Устранение избыточности: 1НФ — атомарные значения, 2НФ — нет зависимости от части ключа, 3НФ — нет транзитивных зависимостей. Денормализация — осознанный шаг ради скорости чтения. → [SQL](/data/sql)
:::

::: details 68. Как устроен индекс B-tree и когда он помогает?
Сбалансированное дерево отсортированных ключей: поиск, диапазоны и сортировка за O(log n). Помогает для селективных условий, JOIN и ORDER BY; бесполезен при низкой селективности и функциях над колонкой. → [Индексы](/data/indexes)
:::

::: details 69. Что такое правило левого префикса?
Составной индекс `(a, b, c)` используется для условий по `a`, `a+b`, `a+b+c`, но не по одному `b`. В MiniCloud индекс `(server_id, created_at)` обслуживает выборку истории сервера с сортировкой по времени. → [Индексы](/data/indexes)
:::

::: details 70. Что такое покрывающий индекс?
Индекс, содержащий все нужные запросу колонки: БД отвечает из индекса, не читая строку таблицы. В EXPLAIN MySQL это `Using index`. → [Индексы](/data/indexes)
:::

::: details 71. Почему индексы не бесплатны?
Каждый замедляет INSERT/UPDATE/DELETE и занимает место. Индексы ставят под реальные запросы, проверяя EXPLAIN. → [Индексы](/data/indexes)
:::

::: details 72. Что такое ACID?
Atomicity — всё или ничего. Consistency — переход между корректными состояниями. Isolation — параллельные транзакции не мешают друг другу. Durability — закоммиченное не теряется. В MiniCloud сервер и первое событие вставляются в одной транзакции. → [Транзакции](/data/transactions)
:::

::: details 73. Назови уровни изоляции и аномалии.
Read Uncommitted (грязное чтение), Read Committed (неповторяющееся чтение), Repeatable Read (фантомы по стандарту), Serializable (ничего). В MySQL InnoDB по умолчанию Repeatable Read. → [Транзакции](/data/transactions)
:::

::: details 74. Оптимистическая или пессимистическая блокировка?
Пессимистическая — `SELECT ... FOR UPDATE`, держим строку до конца транзакции. Оптимистическая — проверяем версию/состояние при записи: `UPDATE ... WHERE status = :from`, как compare-and-set в MiniCloud. Оптимистическая лучше при редких конфликтах. → [Транзакции](/data/transactions)
:::

::: details 75. Что такое deadlock и что с ним делать?
Две транзакции ждут блокировки друг друга. InnoDB обнаруживает и откатывает одну. Лечение: одинаковый порядок захвата строк, короткие транзакции, индексы под условия UPDATE, ретрай откатившейся транзакции. → [Транзакции](/data/transactions)
:::

::: details 76. Как прочитать EXPLAIN?
Смотреть `type` (ALL — полный скан, плохо; ref/range/const — хорошо), `key` — какой индекс выбран, `rows` — оценка строк, `Extra` — `Using filesort`, `Using temporary` как сигналы проблем. → [Индексы](/data/indexes)
:::

## MySQL

::: details 77. Почему InnoDB?
Транзакции, row-level блокировки, внешние ключи, восстановление после сбоя через redo log, MVCC. MyISAM ничего этого не умеет. → [MySQL](/data/mysql)
:::

::: details 78. Что такое кластерный индекс в InnoDB?
Строки физически хранятся в порядке первичного ключа, а вторичные индексы хранят PK. Поэтому длинный или случайный PK (UUID v4) раздувает вторичные индексы и фрагментирует вставки. → [MySQL](/data/mysql)
:::

::: details 79. Как работает репликация MySQL?
Primary пишет изменения в binlog, реплики читают и применяют его, обычно асинхронно. Реплики разгружают чтение, но отстают (replication lag) — читать «только что записанное» надо с primary. → [MySQL](/data/mysql)
:::

::: details 80. DATETIME или TIMESTAMP?
TIMESTAMP хранит UTC и конвертирует по часовому поясу сессии, диапазон до 2038 года. DATETIME хранит как есть. MiniCloud использует `datetime(3)` и `timezone: 'Z'` в TypeORM, чтобы всё было в UTC. → [MySQL](/data/mysql)
:::

::: details 81. Почему DECIMAL, а не FLOAT для денег?
FLOAT — двоичная дробь с ошибками округления. DECIMAL — точное десятичное число. Ещё вариант — хранить деньги в целых копейках. Нюанс mysql2: DECIMAL приходит в JS строкой. → [MySQL](/data/mysql)
:::

## TypeORM

::: details 82. Data Mapper или Active Record?
Active Record — методы сохранения на самой сущности (`user.save()`). Data Mapper — сущность чистая, работа через Repository. В Nest принято Data Mapper, как и в MiniCloud. → [TypeORM](/data/typeorm)
:::

::: details 83. Почему synchronize: true нельзя в проде?
Он меняет схему по сущностям при старте: переименование превращается в удаление колонки с данными, нет ревью и истории. MiniCloud — только миграции (ADR-0004). → [TypeORM](/data/typeorm)
:::

::: details 84. Как сделать транзакцию в TypeORM?
`dataSource.transaction(async (manager) => { ... })` — все операции через переданный `manager`, исключение откатывает всё. Так сделан заказ сервера в MiniCloud. → [TypeORM](/data/typeorm)
:::

::: details 85. Что такое проблема N+1 и как её решить в TypeORM?
Один запрос за списком и по запросу на каждый элемент за связью. Решения: `relations`/`leftJoinAndSelect` в одном запросе, или батч-загрузка по `IN (...)`. → [TypeORM](/data/typeorm)
:::

::: details 86. Repository или QueryBuilder?
Repository — для простого CRUD с `find*`. QueryBuilder — для сложных JOIN, GROUP BY, подзапросов. В MiniCloud отчёт поддержки «тариф × статус» сделан QueryBuilder'ом. → [TypeORM](/data/typeorm)
:::

::: details 87. Как узнать, что UPDATE ничего не изменил?
`manager.update()` возвращает `UpdateResult` с `affected`. В MiniCloud `affected === 0` при compare-and-set означает, что статус уже поменял кто-то другой → 409. → [TypeORM](/data/typeorm)
:::

## Очереди и RabbitMQ

::: details 88. Зачем нужна очередь сообщений?
Развязать отправителя и исполнителя: быстрый ответ клиенту, работа переживает рестарты, сглаживание пиков, независимое масштабирование. MiniCloud ставит создание сервера в очередь и отвечает 202. → [Очереди](/messaging/queues)
:::

::: details 89. Что такое exchange, queue и binding?
Продюсер публикует в exchange, тот по bindings и routing key раскладывает копии по очередям, потребители читают из очередей. Продюсер не знает об очередях. → [RabbitMQ](/messaging/rabbitmq)
:::

::: details 90. Какие типы exchange бывают?
direct — точное совпадение routing key; fanout — во все привязанные очереди; topic — по шаблону с `*` и `#`; headers — по заголовкам. MiniCloud: direct для команд, fanout для событий, retry и DLX. → [RabbitMQ](/messaging/rabbitmq)
:::

::: details 91. Что такое ack, nack и prefetch?
Ack — сообщение обработано, можно удалить. Nack — не обработано, вернуть (`requeue`) или отправить в DLX. Prefetch — сколько неподтверждённых сообщений брокер выдаёт потребителю; в MiniCloud 5. → [RabbitMQ](/messaging/rabbitmq)
:::

::: details 92. Что такое DLQ?
Очередь недоставленных сообщений (dead letter queue): туда уходят отвергнутые, просроченные по TTL или не влезшие сообщения через dead letter exchange. В MiniCloud после трёх неудачных попыток команда уходит в `worker.server-commands.dlq`. → [Надёжность](/messaging/reliability)
:::

::: details 93. Как сделать отложенный retry в RabbitMQ без плагинов?
Очередь с `messageTtl` без потребителей и с DLX, указывающим обратно на рабочий exchange. Сообщение полежит TTL и вернётся. Счётчик попыток — в заголовке, в MiniCloud `x-attempt`. → [Надёжность](/messaging/reliability)
:::

::: details 94. Почему не nack(requeue=true) для ретрая?
Сообщение вернётся мгновенно — горячий цикл без задержки и без счётчика попыток. Ядовитое сообщение будет крутиться вечно. → [Надёжность](/messaging/reliability)
:::

::: details 95. At-most-once, at-least-once, exactly-once?
At-most-once — может потеряться, не дублируется. At-least-once — не теряется, может дублироваться (RabbitMQ с ручным ack). Exactly-once в распределённой системе на практике — at-least-once плюс идемпотентный обработчик. → [Надёжность](/messaging/reliability)
:::

::: details 96. Что такое transactional outbox?
Сообщение пишется в таблицу outbox в той же транзакции, что и бизнес-данные, а отдельный relay публикует его в брокер. Закрывает дыру «БД закоммитили, а publish потерялся» — та самая известная дыра в ADR-0001 MiniCloud. → [Надёжность](/messaging/reliability)
:::

::: details 97. Как сделать обработчик идемпотентным?
Проверять текущее состояние перед действием (compare-and-set по статусу, как в воркере MiniCloud), хранить обработанные messageId, использовать уникальные ключи в БД. Повтор не должен создавать второй эффект. → [Надёжность](/messaging/reliability)
:::

## Масштабирование и кэш

::: details 98. Вертикальное или горизонтальное масштабирование?
Вертикальное — мощнее машина, просто, но есть потолок. Горизонтальное — больше машин за балансировщиком, требует stateless-сервисов. api MiniCloud stateless, поэтому его можно поставить N штук. → [Масштабирование](/scale/scaling)
:::

::: details 99. Что мешает поставить api в N экземпляров?
Состояние в памяти: сессии, кэши, WebSocket/SSE-подписки, cron-задачи, которые запустятся N раз. В MiniCloud SSE решён fanout exchange: каждый инстанс получает все события в свою эксклюзивную очередь. → [Масштабирование](/scale/scaling)
:::

::: details 100. Шардирование или репликация?
Репликация — копии одних данных, масштабирует чтение и даёт отказоустойчивость. Шардирование — делит данные между узлами по ключу, масштабирует запись, но усложняет запросы через шарды. → [Масштабирование](/scale/scaling)
:::

::: details 101. Что такое CAP-теорема?
При сетевом разделении (P) система выбирает между согласованностью (C) и доступностью (A). На практике выбор — что делать при сбое сети: отказать или ответить возможно устаревшими данными. → [Масштабирование](/scale/scaling)
:::

::: details 102. Какие стратегии кэширования знаешь?
Cache-aside (приложение читает кэш, при промахе — БД и запись в кэш), read-through, write-through, write-behind. Самая частая — cache-aside с TTL. → [Кэширование](/scale/caching)
:::

::: details 103. Как инвалидировать кэш?
TTL, удаление ключа при записи, версионирование ключей. «Две сложные вещи в программировании: инвалидация кэша и именование». Удалять ключ после коммита, а не до. → [Кэширование](/scale/caching)
:::

::: details 104. Что такое cache stampede и как с ним бороться?
Популярный ключ истёк, и сотни запросов одновременно идут в БД. Решения: блокировка на перестроение (один считает, остальные ждут), случайный разброс TTL, фоновое обновление до истечения. → [Кэширование](/scale/caching)
:::

::: details 105. Что такое три столпа наблюдаемости?
Логи (что произошло), метрики (сколько и как быстро: RED — rate, errors, duration), трейсы (путь запроса через сервисы). Плюс correlation id, сквозной через HTTP и сообщения очереди. → [Наблюдаемость](/scale/observability)
:::

## Браузер

::: details 106. Что происходит, когда вводишь URL в браузер?
DNS → TCP (+TLS) → HTTP-запрос → ответ HTML → парсинг в DOM, CSS в CSSOM → render tree → layout → paint → composite. Скрипты без `defer`/`async` блокируют парсинг. → [Браузер](/frontend/browser)
:::

::: details 107. Reflow или repaint?
Reflow (layout) — пересчёт геометрии, дорого и каскадно. Repaint — перерисовка без смены геометрии. Анимации `transform` и `opacity` идут на композиторе и не вызывают ни того ни другого. → [Браузер](/frontend/browser)
:::

::: details 108. defer или async у script?
Оба качаются параллельно с парсингом. `async` выполняется сразу по загрузке, порядок не гарантирован. `defer` — после парсинга в порядке объявления. ES-модули ведут себя как defer по умолчанию. → [Браузер](/frontend/browser)
:::

::: details 109. Что такое всплытие и делегирование событий?
Событие проходит фазу перехвата сверху вниз, затем всплывает от цели к корню. Делегирование — один обработчик на родителе ловит события детей через `event.target`; экономит память и работает для динамических элементов. → [Браузер](/frontend/browser)
:::

::: details 110. Какие есть способы хранения в браузере?
Cookie (уходят на сервер с каждым запросом, ~4 КБ), localStorage (постоянно, ~5 МБ, синхронно), sessionStorage (до закрытия вкладки), IndexedDB (большие структурированные данные, асинхронно). → [Браузер](/frontend/browser)
:::

::: details 111. Как браузер кэширует ресурсы?
`Cache-Control` (max-age, no-cache, no-store, immutable), валидация через ETag/Last-Modified и 304. В MiniCloud nginx отдаёт хешированные `/assets/` с `immutable` на год. → [Браузер](/frontend/browser)
:::

::: details 112. Что такое Core Web Vitals?
LCP — скорость отрисовки главного контента, INP — отзывчивость на ввод, CLS — визуальная стабильность (сдвиги вёрстки). Метрики Google для UX и SEO. → [Браузер](/frontend/browser)
:::

## CSS

::: details 113. Что такое box model и box-sizing?
Контент + padding + border + margin. `box-sizing: border-box` включает padding и border в заданную ширину — так предсказуемее. → [HTML и CSS](/frontend/html-css)
:::

::: details 114. Как считается специфичность?
Inline-стили → id → классы/атрибуты/псевдоклассы → теги/псевдоэлементы. `!important` перебивает всё и обычно признак проблемы. При равной специфичности побеждает последнее правило. → [HTML и CSS](/frontend/html-css)
:::

::: details 115. Flexbox или Grid?
Flexbox — одномерная раскладка (строка или колонка). Grid — двумерная (строки и колонки одновременно). Часто вместе: Grid для каркаса страницы, Flex внутри компонентов. → [HTML и CSS](/frontend/html-css)
:::

::: details 116. Какие значения position бывают?
static, relative (смещение от своего места), absolute (от ближайшего позиционированного предка), fixed (от вьюпорта), sticky (relative до порога прокрутки, потом fixed). → [HTML и CSS](/frontend/html-css)
:::

::: details 117. Что такое БЭМ?
Методология именования: блок, элемент `block__element`, модификатор `block--modifier`. Даёт плоскую специфичность и понятную структуру. Используется в SCSS панели MiniCloud. → [HTML и CSS](/frontend/html-css)
:::

## React

::: details 118. Что такое virtual DOM и reconciliation?
React строит дерево элементов, сравнивает новое со старым (diffing) и применяет к DOM минимальные изменения. Ключи `key` помогают сопоставить элементы списка. → [React](/frontend/react)
:::

::: details 119. Почему key не должен быть индексом?
При вставке или удалении элементов индексы сдвигаются, React путает элементы, теряет состояние инпутов и делает лишнюю работу. Ключ — стабильный уникальный id. → [React](/frontend/react)
:::

::: details 120. Как работают зависимости useEffect?
Эффект запускается после рендера, если изменилась любая зависимость (сравнение `Object.is`). Пустой массив — один раз после монтирования; без массива — после каждого рендера. Функция очистки вызывается перед следующим запуском и при размонтировании. → [React](/frontend/react)
:::

::: details 121. useMemo, useCallback и React.memo — зачем?
`useMemo` кэширует вычисление, `useCallback` — ссылку на функцию, `React.memo` пропускает рендер компонента при тех же пропсах. Нужны, когда реально есть дорогой рендер или стабильность ссылок важна для эффектов. → [React](/frontend/react)
:::

::: details 122. Controlled или uncontrolled компонент?
Controlled — значение в состоянии React, каждый ввод через `onChange`. Uncontrolled — значение в DOM, читается через ref. react-hook-form в support MiniCloud использует uncontrolled ради производительности. → [React](/frontend/react)
:::

::: details 123. Что решает TanStack Query?
Серверное состояние: кэш по ключам, дедупликация запросов, фоновое обновление, ретраи, инвалидация после мутаций. В support MiniCloud страница сервера опрашивается через `refetchInterval`, пока статус не устоялся. → [Состояние и данные](/frontend/state-and-data)
:::

::: details 124. Context или стейт-менеджер?
Context — для редко меняющихся глобальных данных (тема, пользователь): при изменении перерисовываются все потребители. Для частых обновлений — Zustand/Redux; для серверных данных — TanStack Query. → [React](/frontend/react)
:::

::: details 125. Как отменить устаревший запрос в эффекте?
`AbortController`: в эффекте создать, передать `signal` в fetch, в очистке вызвать `abort()`. Иначе медленный старый ответ перезапишет свежий (race condition). → [React](/frontend/react)
:::

## Vue

::: details 126. Как устроена реактивность Vue 3?
На Proxy: при чтении свойства в эффекте регистрируется зависимость, при записи эффект перезапускается. `ref` для примитивов (доступ через `.value`), `reactive` для объектов. → [Vue](/frontend/vue)
:::

::: details 127. computed или watch?
`computed` — производное значение, кэшируется и пересчитывается только при изменении зависимостей. `watch` — побочный эффект в ответ на изменение (запрос, запись в localStorage). → [Vue](/frontend/vue)
:::

::: details 128. Options API или Composition API?
Options — код разложен по `data/methods/computed`. Composition — логика группируется по смыслу в `setup`, легко выносится в composables и лучше типизируется. В MiniCloud Pinia-сторы в options-стиле, компоненты — `script setup`. → [Vue](/frontend/vue)
:::

::: details 129. Как компоненты общаются?
Вниз — props, вверх — emit событий, двусторонне — `v-model`, сквозь дерево — provide/inject, глобально — Pinia. → [Vue](/frontend/vue)
:::

::: details 130. Что такое Pinia?
Официальный стор Vue: state, getters, actions, поддержка devtools и TS. В панели MiniCloud стор `servers` грузит список и патчит его событиями SSE через `applyStatusEvent`. → [Vue](/frontend/vue)
:::

::: details 131. v-if или v-show?
`v-if` реально создаёт и уничтожает элементы — дешевле при редком переключении. `v-show` только меняет `display` — дешевле при частом. → [Vue](/frontend/vue)
:::

::: details 132. Зачем nextTick?
Vue обновляет DOM асинхронно, пачкой. `nextTick` ждёт, пока DOM отразит изменения состояния, например, чтобы измерить элемент или поставить фокус. → [Vue](/frontend/vue)
:::

## Nuxt

::: details 133. Чем SSR отличается от CSR и SSG?
CSR — сервер отдаёт пустой HTML, рендерит браузер. SSR — HTML рендерится на сервере на каждый запрос, потом гидратация. SSG — HTML генерируется заранее при сборке. Витрина MiniCloud — SSR ради SEO. → [Nuxt](/frontend/nuxt)
:::

::: details 134. Что такое гидратация и hydration mismatch?
Клиентский JS «оживляет» серверный HTML, навешивая обработчики. Mismatch — HTML клиента не совпал с серверным: `Date.now()`, `Math.random()`, `window` в рендере. → [Nuxt](/frontend/nuxt)
:::

::: details 135. useFetch или useAsyncData?
`useAsyncData` — общий примитив: ключ + любая асинхронная функция, данные с сервера передаются клиенту без повторного запроса. `useFetch` — обёртка над ним с `$fetch` по URL. В MiniCloud `useAsyncData` с api-client. → [Nuxt](/frontend/nuxt)
:::

::: details 136. Что такое runtimeConfig?
Конфиг Nuxt, который можно переопределить env-переменными `NUXT_*` в рантайме без пересборки. Ключи вне `public` доступны только на сервере — так в MiniCloud внутренний URL api не попадает в браузер. → [Nuxt](/frontend/nuxt)
:::

::: details 137. Что такое Nitro?
Серверный движок Nuxt: серверные маршруты в `server/api`, сборка в самодостаточный `.output`. В MiniCloud маршрут `server/api/v1/[...path].ts` проксирует запросы браузера в api. → [Nuxt](/frontend/nuxt)
:::

## Docker

::: details 138. Контейнер vs VM?
Контейнер — процесс с namespaces и cgroups на общем ядре: лёгкий, быстрый, слабее изолирован. VM — своё ядро на гипервизоре. → [Docker](/devops/docker)
:::

::: details 139. Почему порядок инструкций в Dockerfile важен?
Промах кэша на шаге пересобирает все следующие. Сначала lockfile и установка зависимостей, потом исходники. → [Docker](/devops/docker)
:::

::: details 140. Зачем multi-stage?
Собрать с полным toolchain, а в рантайм отдать только результат. В MiniCloud runtime-образ api — alpine с скомпилированным JS и prod-зависимостями из `pnpm deploy --prod`. → [Docker](/devops/docker)
:::

::: details 141. CMD в exec-форме или shell-форме?
Exec (`["node","main.js"]`) — процесс становится PID 1 и получает SIGTERM. Shell-форма запускает `sh`, который не пробрасывает сигнал, и приложение убивают через 10 секунд. → [Docker](/devops/docker)
:::

::: details 142. Как compose понимает порядок запуска?
`depends_on` с `condition: service_healthy` или `service_completed_successfully`. В MiniCloud: mysql и rabbitmq healthy → migrate завершился → api, worker → api healthy → фронты. → [Compose](/devops/compose)
:::

::: details 143. Named volume или bind mount?
Named volume — данные под управлением Docker, для БД. Bind mount — папка хоста, для исходников при hot reload. → [Compose](/devops/compose)
:::

::: details 144. Что такое expand/contract при миграциях?
Сначала обратно совместимо расширяем схему, деплоим код, переносим данные, и только потом удаляем старое. Так старый и новый код переживают rolling update на одной схеме. → [CI/CD и деплой](/devops/ci-deploy)
:::

## Git

::: details 145. merge или rebase?
Merge сохраняет историю как была и создаёт merge-коммит. Rebase переписывает коммиты поверх новой базы — линейная история. Не делать rebase опубликованных общих веток. → [Git](/basics/git)
:::

::: details 146. Чем git reset отличается от git revert?
`reset` двигает указатель ветки назад, переписывая историю (soft/mixed/hard). `revert` создаёт новый коммит, отменяющий изменения, — безопасно для общих веток. → [Git](/basics/git)
:::

::: details 147. Что такое git cherry-pick?
Перенос конкретного коммита на текущую ветку как нового коммита. Типичное применение — хотфикс из main в релизную ветку. → [Git](/basics/git)
:::

::: details 148. Как найти коммит, который сломал тест?
`git bisect`: отметить хороший и плохой коммиты, git бинарным поиском предлагает коммиты на проверку. Можно автоматизировать через `git bisect run <команда теста>`. → [Git](/basics/git)
:::

::: details 149. Что такое git flow и trunk-based development?
Git flow — долгие ветки develop/release/hotfix, подходит для редких релизов. Trunk-based — короткие ветки и частые слияния в main, незаконченное прячется за feature flags; стандарт для CI/CD. → [Git](/basics/git)
:::

::: details 150. Как восстановить «потерянный» после reset коммит?
`git reflog` показывает все перемещения HEAD; находишь хеш и делаешь `git reset --hard <hash>` или создаёшь от него ветку. → [Git](/basics/git)
:::

## Шпаргалка

- Отвечай сначала сутью в одном предложении, потом пример. Пример из MiniCloud — лучший пример.
- Не знаешь — скажи, как бы рассуждал и где бы посмотрел. Это лучше уверенной ошибки.
- Слабые разделы — перечитай целиком: ссылка в конце каждого ответа.
- Самые частые темы собеседований: event loop, this/замыкания, индексы и транзакции, идемпотентность и очереди, жизненный цикл React/Vue, Dockerfile.

## Почитать

- [Банк вопросов fullstack — enigmai.ru](https://enigmai.ru/prep/fullstack)
- [Front End Interview Handbook](https://github.com/yangshun/front-end-interview-handbook)
- [roadmap.sh](https://roadmap.sh/)
- [learn.javascript.ru](https://learn.javascript.ru/)
- [Что читать дальше](/interview/resources)
