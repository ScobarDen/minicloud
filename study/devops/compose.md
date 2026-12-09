# Docker Compose

Compose описывает многоконтейнерное приложение одним YAML-файлом: какие сервисы, из каких образов, с какими портами, томами, переменными и в каком порядке стартовать. На собеседовании попросят прочитать `docker-compose.yml` и объяснить порядок запуска, а потом спросят, чем это отличается от Kubernetes.

## Как устроен файл

```yaml
services: # контейнеры
  api:
    image: minicloud/api:latest
volumes: # именованные тома
  mysql-data:
networks: # сети (необязательно, есть default)
  backend:
```

- Каждый ключ в `services` — сервис; compose создаёт из него один или несколько контейнеров (`<project>-api-1`).
- **Имя проекта (project name)** по умолчанию — имя папки. От него зависят имена контейнеров, сети `<project>_default` и томов `<project>_mysql-data`.
- Ключ `version:` в начале файла устарел, современный Compose v2 (`docker compose`, без дефиса) его игнорирует.

### Расширения и якоря YAML

Ключи с префиксом `x-` compose игнорирует — туда кладут общие куски и переиспользуют через якоря YAML:

```yaml
x-backend-env: &backend-env # объявили якорь
  DB_HOST: mysql
  RABBITMQ_URL: amqp://${RABBITMQ_USER:-minicloud}:${RABBITMQ_PASSWORD:-minicloud}@rabbitmq:5672

services:
  api:
    environment:
      <<: *backend-env # вмержили
      PORT: 3000
```

Так в MiniCloud одна и та же настройка БД и брокера попадает в `migrate`, `api` и `worker` без копипасты.

## image vs build

```yaml
services:
  mysql:
    image: mysql:8.4 # готовый образ из реестра

  api:
    build:
      context: . # что отправляется демону (корень монорепо)
      dockerfile: apps/api/Dockerfile
      target: runtime # до какой стадии multi-stage собирать
      args:
        NODE_VERSION: 22-alpine
    image: minicloud/api:latest # каким тегом назвать собранное
```

- Только `image` — скачать и запустить.
- `build` + `image` — собрать и пометить тегом. В MiniCloud `migrate` и `api` указывают один `build` и один тег `minicloud/api:latest`: схема и код гарантированно из одной сборки.
- `context` — корень монорепо, потому что Dockerfile приложению нужны `pnpm-lock.yaml` и `packages/*`.

## ports vs expose

```yaml
ports:
  - '3000:3000' # HOST:CONTAINER — доступно с хоста
  - '127.0.0.1:3306:3306' # только с localhost хоста, не из локальной сети
  - '8081:8080' # снаружи 8081, внутри nginx слушает 8080
expose:
  - '3000' # только документация, внутри сети порты и так открыты
```

::: warning Подводный камень
`ports: '3306:3306'` по умолчанию слушает на **всех интерфейсах** хоста — БД доступна из локальной сети или интернета, если хост публичный. Для dev-инструментов пиши `127.0.0.1:3306:3306`. Docker к тому же обходит правила ufw/iptables хоста при публикации портов.
:::

Кавычки вокруг портов — привычка: YAML 1.1 когда-то читал `22:22` как число в шестидесятеричной системе.

## environment и .env

Три разных механизма, которые часто путают:

| Механизм                    | Что делает                                                  |
| --------------------------- | ----------------------------------------------------------- |
| файл `.env` рядом с compose | подставляет значения в **сам YAML** (`${VAR}`) при парсинге |
| `environment:`              | задаёт переменные **внутри контейнера**                     |
| `env_file:`                 | читает переменные из файла **внутрь контейнера**            |

```yaml
services:
  api:
    env_file: ./apps/api/.env # всё из файла — в контейнер
    environment:
      PORT: 3000 # перекрывает env_file
      JWT_ACCESS_SECRET: ${JWT_ACCESS_SECRET:-change-me-access}
```

### Подстановка с дефолтами

| Синтаксис            | Значение                                         |
| -------------------- | ------------------------------------------------ |
| `${VAR}`             | значение или пустая строка (с предупреждением)   |
| `${VAR:-default}`    | default, если VAR не задана **или пустая**       |
| `${VAR-default}`     | default, только если VAR не задана               |
| `${VAR:?error text}` | упасть с ошибкой, если не задана или пустая      |
| `$$`                 | литерал `$` (не подставлять, отдать в контейнер) |

В MiniCloud все значения имеют дефолты, поэтому `.env` для первого запуска не нужен. А `$$` использован в healthcheck MySQL:

```yaml
test: ['CMD-SHELL', 'mysqladmin ping -h 127.0.0.1 -u root -p$$MYSQL_ROOT_PASSWORD --silent']
```

`$$MYSQL_ROOT_PASSWORD` превращается в `$MYSQL_ROOT_PASSWORD`, и раскрывает его уже shell внутри контейнера.

::: tip Для прода
`${JWT_SECRET:?JWT_SECRET is required}` лучше, чем дефолт `change-me`: забытый секрет уронит запуск, а не тихо уедет в прод.
:::

## Volumes: named vs bind mount

|                  | Named volume                                 | Bind mount                          | Anonymous volume                             |
| ---------------- | -------------------------------------------- | ----------------------------------- | -------------------------------------------- |
| Синтаксис        | `mysql-data:/var/lib/mysql`                  | `./apps/api/src:/repo/apps/api/src` | `/repo/apps/site/node_modules`               |
| Где живут данные | в области Docker (`/var/lib/docker/volumes`) | в папке хоста                       | в области Docker, без имени                  |
| Зачем            | данные БД, брокера                           | исходники для hot reload, конфиги   | «защитить» папку от перекрытия bind mount'ом |
| Права            | Docker инициализирует содержимым образа      | как на хосте (источник проблем)     | как named                                    |
| Удаление         | `docker compose down -v`                     | никогда, это твоя папка             | `down -v`                                    |

```yaml
services:
  mysql:
    volumes:
      - mysql-data:/var/lib/mysql
volumes:
  mysql-data: # объявить на верхнем уровне обязательно
```

- `docker compose down` — контейнеры и сеть удалены, **тома остались**: данные переживают пересоздание.
- `docker compose down -v` — тома тоже удалены, база чистая.

Трюк с анонимным томом из `docker-compose.dev.yml`: bind mount всей папки `./apps/site` перекрыл бы `node_modules` и `.nuxt` из образа (собранные под Linux) папкой с хоста. Анонимные тома на эти пути «прокалывают» bind mount, и контейнер видит свои `node_modules`.

## Сети и DNS по имени сервиса

Compose создаёт сеть `<project>_default` и подключает к ней все сервисы. Внутри сети работает **встроенный DNS Docker** (127.0.0.11): имя сервиса резолвится в IP его контейнера(ов).

```text
api → mysql:3306         (DB_HOST: mysql)
api → rabbitmq:5672      (RABBITMQ_URL: amqp://...@rabbitmq:5672)
nginx (panel) → api:3000 (proxy_pass http://api:3000)
site (SSR) → api:3000    (NUXT_API_INTERNAL_URL)
браузер → localhost:8081 (опубликованный порт panel)
```

::: warning Подводный камень
`localhost` внутри контейнера — это **сам контейнер**, а не хост и не соседний сервис. `DB_HOST=localhost` в контейнере api не найдёт MySQL. Внутри сети — имя сервиса; к хосту из контейнера — `host.docker.internal` (Docker Desktop из коробки, на Linux через `extra_hosts: ['host.docker.internal:host-gateway']`).
:::

Свои сети — для изоляции:

```yaml
services:
  api:
    networks: [frontend, backend]
  mysql:
    networks: [backend] # panel до MySQL не дотянется
  panel:
    networks: [frontend]
networks:
  frontend:
  backend:
```

В MiniCloud все в одной `default` — для учебного стенда достаточно.

## depends_on и условия

Простой `depends_on: [mysql]` ждёт только **запуска** контейнера, а не готовности MySQL. Контейнер MySQL стартует за секунду, а принимать соединения начинает через 10–30 секунд.

```yaml
depends_on:
  mysql:
    condition: service_healthy # ждать healthcheck = healthy
  migrate:
    condition: service_completed_successfully # ждать выхода с кодом 0
  cache:
    condition: service_started # по умолчанию, просто запуск
```

- `service_healthy` — у зависимости должен быть `healthcheck`.
- `service_completed_successfully` — для одноразовых задач (миграции). Если `migrate` упал с ненулевым кодом, `api` не стартует вовсе — и это правильно.

::: info depends_on работает только при старте
Если MySQL или RabbitMQ упадёт позже, compose не остановит api. Приложение само должно уметь переподключаться. В MiniCloud пул mysql2 под TypeORM открывает новые соединения при следующих запросах, а `RabbitService` в api и worker при старте делает до 10 попыток `connectWithRetry`, а на обрыве — `scheduleReconnect` с паузой 2 с → ×2 → максимум 30 с.
:::

## healthcheck

```yaml
healthcheck:
  test: ['CMD', 'wget', '-qO-', 'http://127.0.0.1:3000/api/health']
  interval: 5s # как часто проверять
  timeout: 5s # сколько ждать ответа одной проверки
  retries: 20 # сколько подряд провалов до unhealthy
  start_period: 10s # «разогрев»: провалы в это время не считаются
```

- `test: ['CMD', ...]` — exec без shell; `['CMD-SHELL', '...']` — через `sh -c` (нужно для `$VAR`, `||`, пайпов).
- Утилита для проверки должна **быть в образе**. В alpine `wget` входит в busybox, `curl` — нет. В distroless нет ни того ни другого.
- Хороший healthcheck проверяет, может ли сервис делать работу: `/api/health` в MiniCloud отвечает 200, только если живы и MySQL, и RabbitMQ, иначе 503. Пока api переподключается к брокеру, канала нет, и health честно отдаёт 503 `degraded`; брокер вернулся — снова 200 без рестарта.

## Restart policies

| Политика         | Поведение                                             |
| ---------------- | ----------------------------------------------------- |
| `no`             | никогда не перезапускать (по умолчанию)               |
| `always`         | всегда, даже после ручного `stop` при рестарте демона |
| `unless-stopped` | всегда, кроме случая, когда остановили вручную        |
| `on-failure[:N]` | только при ненулевом коде выхода, до N раз            |

В MiniCloud долгоживущие сервисы — `unless-stopped`, а `migrate` — явно `'no'`: отработавшая задача не должна крутиться в цикле. Кавычки важны: голый `no` в YAML 1.1 — это `false`.

## Одноразовый сервис migrate

```yaml
migrate:
  build:
    context: .
    dockerfile: apps/api/Dockerfile
    target: runtime
  image: minicloud/api:latest
  environment:
    <<: *backend-env
  command:
    [
      'sh',
      '-c',
      'node_modules/.bin/typeorm migration:run -d dist/database/data-source.js && node dist/database/seed.js',
    ]
  depends_on:
    mysql:
      condition: service_healthy
  restart: 'no'
```

Почему миграции — отдельный сервис, а не `migrationsRun: true` в api:

1. **Несколько реплик api** не должны одновременно мигрировать одну базу (гонка, блокировки, двойное применение).
2. **api никогда не меняет схему** — принцип наименьших привилегий: в проде у api может не быть прав на DDL.
3. **Явный шаг с кодом выхода**: упала миграция — api вообще не стартует (`service_completed_successfully`), а не запускается на полусломанной схеме.
4. Тот же образ — значит та же сборка: миграции и сущности не разъедутся.

В Kubernetes то же самое делают `Job` или init-контейнером, в CI — отдельным шагом пайплайна перед раскаткой. Подробнее — [ADR-0004](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0004-typeorm-migrations.md) и [TypeORM](/data/typeorm).

## Override-файлы и docker-compose.dev.yml

Compose умеет накладывать файлы друг на друга: скалярные значения перезаписываются, списки и мапы **сливаются**.

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Автоматически подхватывается `docker-compose.override.yml`, если он есть рядом. В MiniCloud dev-файл назван явно, чтобы обычный `docker compose up` давал продоподобный стек.

Что делает `docker-compose.dev.yml`:

```yaml
x-polling: &polling
  CHOKIDAR_USEPOLLING: 'true'
  VITE_USE_POLLING: 'true'
  TSC_WATCHFILE: DynamicPriorityPolling

services:
  api:
    build:
      target: dev # стадия с dev-зависимостями и CMD pnpm dev
    image: minicloud/api:dev # отдельный тег: migrate остаётся на runtime-образе
    environment:
      <<: *polling
    volumes:
      - ./apps/api/src:/repo/apps/api/src # bind mount исходников

  site:
    build:
      target: dev
    ports: !override # заменить список, а не дописать к '3001:3000'
      - '3001:3001'
    volumes:
      - ./apps/site:/repo/apps/site
      - /repo/apps/site/node_modules # анонимные тома
      - /repo/apps/site/.nuxt
```

- **`target: dev`** — меняется только стадия сборки, остальное (`context`, `dockerfile`) наследуется из базового файла.
- **Отдельный `image: minicloud/api:dev`** — иначе dev-сборка перезаписала бы тег `latest`, и `migrate` запустился бы из dev-образа.
- **`!override`** — YAML-тег Compose (с v2.24): списки по умолчанию сливаются, и без него у site было бы два маппинга. Есть и `!reset` — сбросить значение к пустому.
- **Polling**: на Windows/macOS bind mount идёт через границу VM Docker Desktop, и события inotify до контейнера не доходят. Watcher'ы (chokidar у Nest/Nuxt, Vite, tsc) переключаются на опрос файлов — дороже по CPU, зато работает.

::: warning Подводный камень
Общие пакеты (`contracts`, `api-client`) собираются внутри образа, bind mount их не покрывает. Поменял контракты — `up --build`.
:::

## Profiles

Сервисы с `profiles` не стартуют по умолчанию — только при явном включении профиля.

```yaml
services:
  adminer:
    image: adminer
    profiles: [tools]
```

```bash
docker compose --profile tools up
```

Удобно для вспомогательных штук: admin-UI БД, нагрузочный генератор, e2e-раннер. В MiniCloud профилей нет.

## Полезные команды

```bash
docker compose up --build          # собрать и поднять, логи в терминале
docker compose up -d               # в фоне (detached)
docker compose up -d worker        # пересоздать один сервис (например, после правки .env)
docker compose ps                  # статусы, health, порты
docker compose logs -f api worker  # хвост логов
docker compose exec api sh         # shell в работающем контейнере
docker compose run --rm migrate    # одноразовый запуск сервиса
docker compose stop worker         # остановить, не удаляя
docker compose restart api
docker compose down                # удалить контейнеры и сеть, тома живут
docker compose down -v             # + удалить тома (чистая БД)
docker compose config              # итоговый YAML после подстановок и override
docker compose up --scale worker=3 # три воркера (без фиксированных ports и container_name)
```

`docker compose config` — главный инструмент отладки: показывает, что реально получилось после `.env`, `${VAR:-default}`, якорей и наложения файлов.

## Полный разбор docker-compose.yml MiniCloud

```mermaid
flowchart TD
  MY["mysql:8.4 (healthcheck: mysqladmin ping)"]
  RB["rabbitmq:4.0-management (healthcheck: diagnostics ping)"]
  MG["migrate (one-shot: migration:run + seed)"]
  API["api :3000 (healthcheck: /api/health)"]
  WK["worker (без портов)"]
  SITE["site :3001 (Nuxt SSR)"]
  PANEL["panel :8081 (nginx + Vue)"]
  SUP["support :8082 (nginx + React)"]

  MY -- "service_healthy" --> MG
  MY -- "service_healthy" --> API
  RB -- "service_healthy" --> API
  MG -- "service_completed_successfully" --> API
  RB -- "service_healthy" --> WK
  MG -- "service_completed_successfully" --> WK
  API -- "service_healthy" --> SITE
  API -- "service_healthy" --> PANEL
  API -- "service_healthy" --> SUP
```

Пройдём по сервисам:

**mysql** — `image: mysql:8.4`. При первом старте (пустой том) образ создаёт базу и пользователя из `MYSQL_DATABASE`/`MYSQL_USER`/`MYSQL_PASSWORD`. Данные в именованном томе `mysql-data`. Порт 3306 открыт на хост для DBeaver и локального `pnpm dev`. Healthcheck `mysqladmin ping` по `127.0.0.1` с `start_period: 20s` и 20 ретраями.

**rabbitmq** — `rabbitmq:4.0-management-alpine` (тег `-management` = веб-UI на 15672). Фиксированный `hostname: rabbitmq` и том только на `/var/lib/rabbitmq/mnesia` — история ниже. Healthcheck `rabbitmq-diagnostics -q ping`.

**migrate** — образ api, команда миграций + seed, ждёт только MySQL, `restart: 'no'`.

**api** — ждёт MySQL, RabbitMQ и успешный `migrate`. Секреты JWT с дефолтами для песочницы. Свой healthcheck на `/api/health`, `restart: unless-stopped`.

**worker** — ждёт RabbitMQ и `migrate` (MySQL неявно: migrate уже его дождался). Параметры симуляции (`PROVISION_FAILURE_RATE`, `RETRY_DELAY_MS`, `WORKER_PREFETCH`) — через env, чтобы ломать систему без пересборки. Портов нет: воркер ни от кого не принимает HTTP.

**site** — Nuxt SSR, `NUXT_API_INTERNAL_URL=http://api:3000` (сервер Nuxt ходит в api по внутренней сети), `NUXT_PUBLIC_PANEL_URL=http://localhost:8081` (ссылка для браузера — снаружи). Маппинг `3001:3000`.

**panel / support** — nginx со статикой, `8081:8080` и `8082:8080`. Ждут healthy api, потому что nginx резолвит `api` из `proxy_pass` при старте.

Итоговая цепочка запуска: `mysql, rabbitmq (healthy) → migrate (exit 0) → api, worker → api (healthy) → site, panel, support`. Всё поднимается одной командой `docker compose up --build`, без ручных шагов — это нефункциональное требование из `docs/requirements.md`.

## Грабли из истории проекта

### RabbitMQ: eacces на .erlang.cookie

**Симптом**: после пересоздания контейнера RabbitMQ падает при старте с ошибкой вида `eacces` при обращении к `/var/lib/rabbitmq/.erlang.cookie`.

**Причина**: в том монтировали весь `/var/lib/rabbitmq`. Там лежит `.erlang.cookie` — секрет для связи Erlang-узлов, к правам на который Erlang очень строг. Если владелец файла в томе не совпадает с пользователем `rabbitmq` в контейнере (том создан другим образом/версией, bind mount с Windows), узел не может его прочитать.

**Решение**: монтировать только каталог базы `/var/lib/rabbitmq/mnesia`, а cookie пусть генерируется внутри контейнера.

**Вторая половина**: RabbitMQ называет каталог данных по имени узла `rabbit@<hostname>`. Hostname контейнера по умолчанию — его случайный id, значит, каждый новый контейнер — новое имя узла и **пустой брокер**, хотя том тот же. Отсюда `hostname: rabbitmq`.

```yaml
rabbitmq:
  hostname: rabbitmq
  volumes:
    - rabbitmq-data:/var/lib/rabbitmq/mnesia
```

### MySQL 8: Public Key Retrieval

**Симптом**: клиент не может подключиться к MySQL 8 по паролю. В DBeaver/JDBC это ошибка `Public Key Retrieval is not allowed`.

**Причина**: плагин аутентификации по умолчанию в MySQL 8 — `caching_sha2_password`. На соединении **без TLS** клиенту, чтобы безопасно передать пароль, нужен RSA-ключ сервера. Получать его от сервера без аутентификации по умолчанию запрещено (атака «человек посередине» могла бы подсунуть свой ключ).

**Решение в MiniCloud**: `extra: { allowPublicKeyRetrieval: true }` в опциях TypeORM у api и worker, с комментарием, что это допустимо только в приватной compose-сети, а в проде — TLS (опция `ssl`). Для DBeaver — то же свойство драйвера `allowPublicKeyRetrieval=true`.

### localhost vs 127.0.0.1 и IPv6 ::1

Две истории про одно и то же:

1. **Healthcheck в alpine.** `wget http://localhost:3000` в контейнере может зарезолвить `localhost` в IPv6 `::1`, а приложение слушает только IPv4 (`0.0.0.0`) — connection refused, контейнер вечно unhealthy. Поэтому во всех healthcheck MiniCloud явно `127.0.0.1`.
2. **Порт на хосте занят другим процессом.** Если у тебя уже запущен свой dev-сервер на 8081 (например, Vite, который слушает `localhost`, а Node с 17-й версии резолвит его в `::1`), то в браузере `http://localhost:8081` может попасть в твой Vite на `::1`, а не в контейнер на IPv4. Видишь «не то приложение» без ошибок. Лечение: открывать `http://127.0.0.1:8081`, остановить чужой процесс или поменять левую часть маппинга (`'18081:8080'`). Проверить, кто держит порт: `netstat -ano | findstr :8081` (Windows), `lsof -i :8081` (macOS/Linux).

## Compose vs Kubernetes

Compose — один хост, один файл, для dev и маленьких стендов. **Kubernetes (k8s)** — оркестратор кластера: размещает контейнеры по нодам, перезапускает, масштабирует, раскатывает обновления.

| Понятие k8s               | Суть                                                                       | Аналог в compose                      |
| ------------------------- | -------------------------------------------------------------------------- | ------------------------------------- |
| **Pod**                   | минимальная единица: один или несколько контейнеров с общей сетью и томами | контейнер сервиса                     |
| **Deployment**            | желаемое число реплик пода + стратегия обновления (rolling)                | сервис с `--scale`                    |
| **Service**               | стабильное DNS-имя и балансировка на поды                                  | DNS по имени сервиса                  |
| **Ingress**               | HTTP-маршрутизация снаружи в Service по хосту/пути, TLS                    | nginx в panel + `ports`               |
| **ConfigMap / Secret**    | конфигурация и секреты, монтируются как env или файлы                      | `environment`, `.env`                 |
| **Job**                   | одноразовая задача до успешного завершения                                 | `migrate` с `restart: 'no'`           |
| **PersistentVolumeClaim** | запрос на постоянный диск                                                  | named volume                          |
| **liveness probe**        | «процесс жив?» — нет → перезапустить контейнер                             | `restart` + healthcheck (частично)    |
| **readiness probe**       | «готов принимать трафик?» — нет → убрать из балансировки                   | `service_healthy` (только при старте) |
| **startup probe**         | дать медленному приложению стартовать, прежде чем включать liveness        | `start_period`                        |

::: tip Как сказать на собесе
«Compose — для локальной разработки и одного хоста: порядок запуска через healthcheck, DNS по имени сервиса. В проде это переехало бы в Kubernetes: api и worker — Deployment'ы с разным числом реплик, migrate — Job перед раскаткой, `/api/health` разделил бы на liveness (процесс жив) и readiness (БД и брокер доступны), секреты — в Secret».
:::

## В MiniCloud

- [docker-compose.yml](https://github.com/ScobarDen/minicloud/blob/main/docker-compose.yml) — весь стек одной командой: якорь `x-backend-env`, цепочка `depends_on` с условиями, healthcheck'и, `migrate`, тома MySQL и RabbitMQ.
- [docker-compose.dev.yml](https://github.com/ScobarDen/minicloud/blob/main/docker-compose.dev.yml) — override для hot reload: `target: dev`, bind mounts, `!override`, polling.
- [.env.example](https://github.com/ScobarDen/minicloud/blob/main/.env.example) — все переменные с комментариями; у каждой есть дефолт в compose.
- [health.controller.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/health/health.controller.ts) — что именно проверяет healthcheck api: `SELECT 1` и соединение с RabbitMQ, 503 при деградации.
- [typeorm-options.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/typeorm-options.ts) — `allowPublicKeyRetrieval` с объяснением.

Что бы улучшил: `127.0.0.1:` в маппинге портов MySQL и RabbitMQ, `${JWT_ACCESS_SECRET:?}` вместо дефолтов вне песочницы, отдельные сети frontend/backend, профиль `tools` для adminer.

## Вопросы на собеседовании

::: details Чем `depends_on` без условия отличается от `condition: service_healthy`?
Без условия compose ждёт только старта контейнера зависимости, а не её готовности. MySQL запущен, но ещё секунд 20 не принимает соединения — api упадёт. `service_healthy` ждёт, пока healthcheck зависимости станет healthy. Для одноразовых задач — `service_completed_successfully`.
:::

::: details Как контейнеры находят друг друга?
Compose создаёт сеть проекта, а встроенный DNS Docker резолвит имя сервиса в IP контейнера. Поэтому api подключается к `mysql:3306`, а nginx проксирует на `http://api:3000`. `localhost` внутри контейнера — сам контейнер.
:::

::: details Named volume или bind mount?
Named volume управляется Docker, переживает пересоздание контейнера, подходит для данных БД. Bind mount — папка хоста, нужна для исходников при hot reload и конфигов; права и производительность зависят от хоста. В MiniCloud MySQL и RabbitMQ на named volumes, исходники в dev — bind mounts.
:::

::: details Чем `ports` отличается от `expose`?
`ports` публикует порт контейнера на интерфейсы хоста. `expose` — документация: внутри общей сети контейнеры и так видят все порты друг друга. По умолчанию `ports` слушает на 0.0.0.0, для dev-баз лучше `127.0.0.1:3306:3306`.
:::

::: details Как работает `.env` и `${VAR:-default}`?
Файл `.env` рядом с compose подставляется в сам YAML при парсинге. `${VAR:-default}` берёт default, если переменная не задана или пустая; `${VAR:?msg}` падает. Внутрь контейнера переменные попадают только через `environment` или `env_file`. Проверить итог — `docker compose config`.
:::

::: details Зачем миграции в отдельном сервисе?
Чтобы несколько реплик api не мигрировали одновременно, чтобы api не нужны были права на DDL и чтобы падение миграции останавливало запуск приложения. В MiniCloud `migrate` — тот же образ api с другой командой, api ждёт `service_completed_successfully`. В k8s это Job или init container.
:::

::: details Как сделать hot reload в контейнере?
Собрать стадию с dev-зависимостями, запустить watch-команду и примонтировать исходники bind mount'ом. На Windows/macOS включить polling, потому что события ФС не проходят через границу VM. В MiniCloud это `docker-compose.dev.yml` с `target: dev` и `CHOKIDAR_USEPOLLING`/`VITE_USE_POLLING`.
:::

::: details Как работают override-файлы?
`-f a.yml -f b.yml` накладывает b на a: скаляры заменяются, списки и мапы сливаются. Чтобы заменить список целиком — тег `!override`, сбросить — `!reset`. `docker-compose.override.yml` подхватывается автоматически.
:::

::: details Что делает `docker compose down -v` и когда это опасно?
Удаляет контейнеры, сеть и тома. Все данные MySQL и очереди RabbitMQ пропадут. Нужно для чистого старта, опасно, если в томе что-то важное.
:::

::: details Какие restart policies бывают?
`no`, `always`, `unless-stopped`, `on-failure[:N]`. Долгоживущим сервисам — `unless-stopped`, одноразовым задачам — `no`, иначе они будут перезапускаться в цикле. В YAML пиши `'no'` в кавычках.
:::

::: details Почему RabbitMQ после пересоздания контейнера потерял очереди, хотя том на месте?
Каталог данных называется по имени узла, в которое входит hostname. Без фиксированного `hostname` новый контейнер получает новый id, новое имя узла и пустой каталог. Решение — `hostname: rabbitmq`. Плюс монтировать только `mnesia`, чтобы не ловить eacces на `.erlang.cookie`.
:::

::: details Почему healthcheck пишет 127.0.0.1, а не localhost?
В alpine `localhost` может зарезолвиться в IPv6 `::1`, а приложение слушает IPv4. Проверка получает connection refused, и контейнер никогда не становится healthy. Явный `127.0.0.1` снимает неоднозначность.
:::

::: details Как отмасштабировать воркер в compose?
`docker compose up -d --scale worker=3`. Работает, потому что у воркера нет фиксированного `ports` и `container_name`. Сообщения распределятся между тремя потребителями очереди (competing consumers), prefetch не даст одному забрать весь бэклог.
:::

::: details Чем Compose отличается от Kubernetes?
Compose — один хост, нет самовосстановления при падении ноды, нет rolling update и автоскейлинга. Kubernetes — кластер: Deployment держит нужное число подов, Service даёт стабильное имя и балансировку, Ingress — вход снаружи, probes управляют перезапуском и трафиком. Compose — для dev и маленьких стендов, k8s — для прода.
:::

::: details Liveness vs readiness probe?
Liveness — «процесс не завис?»: провал → контейнер перезапускают. Readiness — «готов обслуживать?»: провал → под убирают из балансировки, но не убивают. Ошибка — проверять БД в liveness: упала БД, и k8s начинает перезапускать все поды api, делая хуже.
:::

::: details Что такое pod и чем он отличается от контейнера?
Pod — группа контейнеров с общим сетевым пространством (один IP, общий localhost) и общими томами, которые всегда размещаются вместе. Обычно один основной контейнер плюс sidecar'ы (прокси, сборщик логов). Масштабируют поды, а не контейнеры.
:::

## Шпаргалка

- `image` — готовый образ; `build: {context, dockerfile, target}` — собрать; оба — собрать и пометить тегом.
- `ports: 'HOST:CONTAINER'` публикует; `expose` — документация.
- `.env` → подстановка в YAML; `environment`/`env_file` → в контейнер. `${VAR:-def}`, `${VAR:?err}`, `$$` = литерал `$`.
- Named volume для данных, bind mount для исходников, анонимный том — «проколоть» bind mount.
- DNS по имени сервиса; `localhost` в контейнере — сам контейнер.
- `depends_on.condition`: `service_started` / `service_healthy` / `service_completed_successfully`.
- healthcheck: `test`, `interval`, `timeout`, `retries`, `start_period`; утилита должна быть в образе.
- restart: `no` для задач, `unless-stopped` для сервисов.
- MiniCloud: mysql, rabbitmq (healthy) → migrate (exit 0) → api, worker; api (healthy) → site, panel, support.
- dev-override: `target: dev`, свой тег, bind mounts, `!override` для списков, polling на Windows.
- RabbitMQ: `hostname` фиксирован, том только на `mnesia`.
- MySQL 8 без TLS: `allowPublicKeyRetrieval` (только в приватной сети).
- Порт занят/IPv6: открывай `127.0.0.1:порт`.
- `docker compose config` — увидеть итоговый файл.
- k8s: Pod, Deployment, Service, Ingress, ConfigMap/Secret, Job, liveness/readiness/startup probes.

## Почитать

- [Docker Docs: Compose file reference](https://docs.docker.com/reference/compose-file/)
- [Docker Docs: Control startup order](https://docs.docker.com/compose/how-tos/startup-order/)
- [Docker Docs: Merge Compose files](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/)
- [Docker Docs: Networking in Compose](https://docs.docker.com/compose/how-tos/networking/)
- [Kubernetes: Concepts](https://kubernetes.io/docs/concepts/)
- [RabbitMQ Docker image (Docker Hub)](https://hub.docker.com/_/rabbitmq)
