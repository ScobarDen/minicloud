# Что читать дальше

Учебник даёт карту и минимум для собеседования. Здесь — куда идти за глубиной: книги, документация, банки вопросов и тренажёры. Только реально существующие ресурсы; где не уверен в конкретной статье — ссылка на корень сайта.

::: tip Как выбирать
Не читай всё подряд. До собеседования — банки вопросов и документация по стеку вакансии. После оффера — книги: они окупаются на горизонте года, а не недели.
:::

## Книги

| Книга                                                                                                                    | Автор           | Зачем                                                                                                                                                                                  | Когда                                                   |
| ------------------------------------------------------------------------------------------------------------------------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **Designing Data-Intensive Applications** / «Высоконагруженные приложения. Программирование, масштабирование, поддержка» | Мартин Клеппман | Главная книга бэкендера: хранение, индексы, репликация, шардирование, транзакции и изоляция, распределённые системы, потоковая обработка. Половина вопросов по system design — отсюда. | Главы 3, 5, 7, 11 — до собеседования, остальное — после |
| **«Чистая архитектура»** (Clean Architecture)                                                                            | Роберт Мартин   | SOLID на уровне компонентов, правило зависимостей, границы модулей. Язык, на котором говорят про архитектуру.                                                                          | Если спрашивают «как бы организовал код»                |
| **«Совершенный код»** (Code Complete)                                                                                    | Стив Макконнелл | Конструирование ПО: имена, функции, обработка ошибок, defensive programming. Толстая, читается выборочно.                                                                              | Фоном, по главе                                         |
| **«Грокаем алгоритмы»** (Grokking Algorithms)                                                                            | Адитья Бхаргава | Самое доступное введение в алгоритмы и O-большое, с картинками. Хватит для live-coding уровня easy/medium.                                                                             | Перед live-coding                                       |
| **You Don't Know JS Yet**                                                                                                | Кайл Симпсон    | Как JS устроен на самом деле: scope, замыкания, this, прототипы, async. Бесплатно на GitHub.                                                                                           | Если плаваешь в «что выведет»                           |

- You Don't Know JS: [github.com/getify/You-Dont-Know-JS](https://github.com/getify/You-Dont-Know-JS)

## Онлайн: документация и учебники

### JavaScript и TypeScript

- [learn.javascript.ru](https://learn.javascript.ru/) — лучший учебник JS на русском: от основ до event loop, промисов и браузерных API. Английская версия — [javascript.info](https://javascript.info/).
- [MDN Web Docs](https://developer.mozilla.org/ru/) — справочник по JS, Web API, HTML, CSS, HTTP. Первоисточник для «как работает X в браузере».
- [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html) — официальный учебник; разделы Narrowing, Generics, Type Manipulation обязательны.
- [Type Challenges](https://github.com/type-challenges/type-challenges) — задачи на типы от easy до extreme; easy и medium хватит для собеседования.

### Бэкенд

- [docs.nestjs.com](https://docs.nestjs.com/) — Fundamentals (providers, modules, lifecycle), Techniques (validation, configuration), Security, Microservices.
- [nodejs.org: документация](https://nodejs.org/docs/latest/api/) и [Learn Node.js](https://nodejs.org/en/learn) — event loop, streams, worker threads.
- [Node.js Best Practices](https://github.com/goldbergyoni/nodebestpractices) — большой сборник практик по структуре, ошибкам, безопасности, продакшену.
- [typeorm.io](https://typeorm.io/) — сущности, связи, QueryBuilder, транзакции, миграции.
- [MySQL Reference Manual](https://dev.mysql.com/doc/refman/8.4/en/) — InnoDB, блокировки, уровни изоляции, EXPLAIN, онлайн-DDL.
- [Use The Index, Luke!](https://use-the-index-luke.com/) — индексы для разработчиков: B-tree, составные индексы, сортировка, пагинация. Лучший источник по теме.
- [RabbitMQ Tutorials](https://www.rabbitmq.com/tutorials) — шесть уроков от hello world до RPC; плюс разделы документации Reliability, Dead Letter Exchanges, Consumer Acknowledgements.

### Фронтенд

- [react.dev](https://react.dev/) — новая документация React: Learn (мышление в React, эффекты, «You Might Not Need an Effect») и Reference по хукам.
- [vuejs.org](https://vuejs.org/) — Essentials, Components In-Depth, Reactivity in Depth; есть [русский перевод](https://ru.vuejs.org/).
- [nuxt.com/docs](https://nuxt.com/docs) — рендеринг, data fetching (`useFetch`, `useAsyncData`), runtime config, server routes.
- [web.dev](https://web.dev/) — производительность, Core Web Vitals, PWA, доступность.
- [patterns.dev](https://www.patterns.dev/) — паттерны проектирования, рендеринга (SSR, SSG, islands) и производительности для фронтенда.

### Инфраструктура

- [docs.docker.com](https://docs.docker.com/) — Dockerfile reference, Build best practices, Compose file reference.
- [Kubernetes Concepts](https://kubernetes.io/docs/concepts/) — чтобы поддержать разговор про pod, deployment, service, probes.
- [The Twelve-Factor App](https://12factor.net/ru/) — 12 принципов облачных приложений, есть на русском.

### Архитектура и system design

- [refactoring.guru](https://refactoring.guru/ru) — паттерны проектирования и рефакторинг с примерами на TypeScript, на русском.
- [System Design Primer](https://github.com/donnemartin/system-design-primer) — классический конспект: масштабирование, кэши, БД, очереди, разборы задач.
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) — короткие визуальные объяснения: протоколы, кэши, CI/CD, архитектурные паттерны.
- [microservices.io](https://microservices.io/patterns/) — каталог паттернов микросервисов: saga, outbox, API gateway, CQRS.

### Дорожные карты

- [roadmap.sh/backend](https://roadmap.sh/backend), [roadmap.sh/frontend](https://roadmap.sh/frontend), [roadmap.sh/full-stack](https://roadmap.sh/full-stack) — что знать по уровню; удобно отметить пробелы.
- [roadmap.sh/nodejs](https://roadmap.sh/nodejs), [roadmap.sh/typescript](https://roadmap.sh/typescript), [roadmap.sh/system-design](https://roadmap.sh/system-design).

## Банки вопросов

- [enigmai.ru/prep/fullstack](https://enigmai.ru/prep/fullstack) — вопросы для fullstack-собеседований.
- [enigmai.ru/prep/backend-nodejs](https://enigmai.ru/prep/backend-nodejs) — вопросы для Node.js-бэкенда.
- [DOU: «255 вопросов для собеседования Node.js-разработчика»](https://dou.ua/lenta/articles/interview-node-js/) — большой список по Node, JS, базам, архитектуре.
- [Front End Interview Handbook](https://github.com/yangshun/front-end-interview-handbook) — вопросы по JS, HTML, CSS и разбор собеседований на фронтенд; сайт — [frontendinterviewhandbook.com](https://www.frontendinterviewhandbook.com/).
- [Блиц этого учебника](/interview/blitz) — 150 вопросов со ссылками на разделы.

## Практика

### Алгоритмы

- [LeetCode: Top Interview 150](https://leetcode.com/studyplan/top-interview-150/) — бери easy и medium по темам: массивы и строки, хеш-таблицы, два указателя, стек, интервалы, связные списки, деревья.
- Минимальный набор перед live-coding: Two Sum, Valid Parentheses, Valid Anagram, Group Anagrams, Merge Intervals, Best Time to Buy and Sell Stock, Contains Duplicate, Longest Substring Without Repeating Characters, Binary Search, LRU Cache.
- Решай на TypeScript и вслух — как на собеседовании. Задачи из [Live-coding](/interview/live-coding) — повторить без подсказок.

### SQL

- [sql-ex.ru](https://www.sql-ex.ru/) — классический русскоязычный тренажёр SQL с рейтингом.
- [LeetCode Database](https://leetcode.com/problemset/database/) и учебный план [SQL 50](https://leetcode.com/studyplan/top-sql-50/) — JOIN, GROUP BY, оконные функции.
- На схеме MiniCloud: подними `docker compose up mysql migrate`, подключись к `localhost:3306` (minicloud/minicloud) и решай задачи из [Live-coding](/interview/live-coding) на настоящих данных seed.

## В MiniCloud

Лучший ресурс для подготовки у тебя уже есть — сам проект. Как совместить чтение с кодом:

- Читаешь главу DDIA про транзакции → открой `transition()` в [servers.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) и объясни, какую аномалию предотвращает compare-and-set.
- Проходишь RabbitMQ Tutorials → сравни с топологией в [worker rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/rabbit/rabbit.service.ts) и [ADR-0002](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0002-rabbitmq-topology-with-amqplib.md).
- Читаешь Use The Index, Luke → проверь индексы в [миграции InitSchema](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/migrations/1733650000000-InitSchema.ts) через `EXPLAIN` на запросах из `support.service.ts`.
- Проходишь microservices.io про outbox → реализуй его в MiniCloud: это закрывает дыру из ADR-0001 и даёт отличную историю для собеседования.
- Эксперименты из [HOW_TO_READ.md](https://github.com/ScobarDen/minicloud/blob/main/HOW_TO_READ.md) (шаг 7 «Ломать») — лучшая подготовка к вопросам «что будет, если упадёт».

## Вопросы на собеседовании

::: details Что ты последнее читал по профессии?
Назови конкретное и расскажи, что применил. Например: «Перечитывал главу DDIA про транзакции и уровни изоляции — после неё в MiniCloud переходы статусов сделаны через compare-and-set, а не через чтение и запись отдельно».
:::

::: details Как ты разбираешься с новой технологией?
Официальная документация и туториалы, потом маленький прототип, потом чтение исходников или issues, если что-то неясно. Пример: RabbitMQ — tutorials, эксперименты в management UI с DLX и TTL, затем решение записано в ADR.
:::

::: details Откуда ты знаешь, что твоё решение — хорошая практика?
Документация и признанные источники (DDIA, документация брокера и БД), ревью коллег, и проверка руками — тест или эксперимент, который ломает систему. Плюс записанное обоснование решения (ADR), которое можно оспорить.
:::

::: details Какие книги ты бы посоветовал джуну?
learn.javascript.ru и You Don't Know JS для языка, «Грокаем алгоритмы» для основ алгоритмов, потом DDIA — для понимания, как работают базы и распределённые системы.
:::

::: details Как следишь за изменениями в экосистеме?
Release notes Node, TypeScript, NestJS, Vue/Nuxt, React; блоги команд фреймворков; roadmap.sh, чтобы видеть пробелы. Но новое тащу в прод, только когда оно решает реальную проблему.
:::

::: details Что такое DDIA и почему её все советуют?
Designing Data-Intensive Applications Клеппмана — книга о том, как устроены системы хранения и обработки данных: модели данных, индексы, репликация, шардирование, транзакции, согласованность, потоки. Её советуют, потому что она объясняет принципы, а не конкретные продукты, и они не устаревают.
:::

::: details Как готовился к этому собеседованию?
Честно: прошёлся по стеку вакансии, повторил основы по документации, порешал задачи на LeetCode и SQL, разобрал свой проект — почему решения такие и что бы улучшил, подготовил вопросы о команде.
:::

::: details Какой ресурс по system design ты бы назвал?
System Design Primer для обзора, DDIA для глубины, ByteByteGo для быстрых визуальных объяснений. И практика: спроектировать знакомую систему, например сервис заказа VPS.
:::

## Шпаргалка

План на две недели до собеседования:

- **Дни 1–3**: [Блиц](/interview/blitz) целиком, слабые разделы — перечитать главы учебника + learn.javascript.ru / TypeScript Handbook.
- **Дни 4–6**: LeetCode easy/medium по 2–3 задачи в день вслух + задачи из [Live-coding](/interview/live-coding).
- **Дни 7–8**: SQL — sql-ex.ru / LeetCode SQL 50, индексы по Use The Index, Luke.
- **Дни 9–10**: DDIA главы 7 (транзакции) и 11 (потоки) + [кейс VPS](/interview/system-design-case) нарисовать с нуля на бумаге.
- **Дни 11–12**: MiniCloud — [вопросы про проект](/interview/project-questions), эксперименты из HOW_TO_READ, рассказ за 2 минуты вслух.
- **День 13**: банки вопросов enigmai.ru и DOU — пробежать и отметить незнакомое.
- **День 14**: отдых, лёгкий повтор шпаргалок. Не учить новое в последний вечер.

## Почитать

- [learn.javascript.ru](https://learn.javascript.ru/)
- [Designing Data-Intensive Applications](https://dataintensive.net/)
- [System Design Primer](https://github.com/donnemartin/system-design-primer)
- [roadmap.sh](https://roadmap.sh/)
- [enigmai.ru/prep/fullstack](https://enigmai.ru/prep/fullstack)
