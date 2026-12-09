# CI/CD и деплой

CI/CD — конвейер, который каждый коммит проверяет, собирает и доставляет до окружения без ручных шагов. На собеседовании Middle/Senior спросят: как устроен ваш пайплайн, как вы катите без простоя, как применяете миграции, как откатываетесь и где храните секреты.

## Термины

- **Continuous Integration (CI)** — каждый push автоматически проходит lint, типы, тесты и сборку. Цель — узнать о поломке за минуты, а не на релизе.
- **Continuous Delivery** — каждый зелёный коммит в main **готов** к выкладке; кнопку «в прод» жмёт человек.
- **Continuous Deployment** — зелёный коммит уезжает в прод **автоматически**.
- **Артефакт (artifact)** — результат сборки, который дальше не пересобирается: Docker-образ с тегом git SHA. Один и тот же образ едет в staging и prod.
- **Окружение (environment)** — dev, staging, prod: свои конфиги и секреты, один и тот же артефакт.

## Пайплайн

```mermaid
flowchart LR
  I["install (pnpm, кэш)"] --> L["lint"]
  I --> T["typecheck"]
  I --> U["unit/e2e tests"]
  L --> B["build"]
  T --> B
  U --> B
  B --> D["docker build (5 образов)"]
  D --> S["scan (trivy)"]
  S --> P["push в registry"]
  P --> M["migrate (staging)"]
  M --> ST["deploy staging"]
  ST --> SM["smoke tests"]
  SM --> A{"approve"}
  A --> PR["migrate + deploy prod"]
```

Принципы:

1. **Fail fast** — дешёвые проверки (lint, typecheck) раньше дорогих (e2e, docker build), независимые — параллельно.
2. **Собрали один раз** — образ собирается один раз и продвигается по окружениям. Пересобирать для prod — значит катить не то, что тестировали.
3. **Тег = git SHA** — однозначная связь «образ ↔ коммит», лёгкий откат.
4. **Воспроизводимость** — `--frozen-lockfile`, закреплённые версии Node и pnpm (у MiniCloud это `packageManager: pnpm@9.15.9` + corepack).
5. **Секреты — только из хранилища CI**, никогда в репозитории и не в логах.

## GitHub Actions для MiniCloud

В репозитории сейчас **нет** CI-конфига (в `docs/estimates.md` прямо записано: «Нет CI/CD, продакшен-деплоя и мониторинга»). Ниже — как бы он выглядел. Это пример для понимания и рассказа, а не файл проекта.

```yaml
# .github/workflows/ci.yml
name: CI

on:
  push:
    branches: [main]
  pull_request:

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true # новый push в PR отменяет старый прогон

permissions:
  contents: read
  packages: write # для push в ghcr.io

jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: pnpm/action-setup@v4 # версию берёт из packageManager в package.json

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm # кэш store pnpm по хешу pnpm-lock.yaml

      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck # сам собирает packages/* первым шагом
      - run: pnpm test # jest (api, worker) + vitest (packages, фронты)
      - run: pnpm build

  integration:
    # Настоящие MySQL и RabbitMQ как service containers: проверяем,
    # что миграции применяются к живой базе, а seed идемпотентен.
    runs-on: ubuntu-latest
    needs: checks
    services:
      mysql:
        image: mysql:8.4
        env:
          MYSQL_ROOT_PASSWORD: root
          MYSQL_DATABASE: minicloud
          MYSQL_USER: minicloud
          MYSQL_PASSWORD: minicloud
        ports: ['3306:3306']
        options: >-
          --health-cmd="mysqladmin ping -h 127.0.0.1 -uroot -proot --silent"
          --health-interval=5s --health-timeout=5s --health-retries=20
      rabbitmq:
        image: rabbitmq:4.0-management-alpine
        env:
          RABBITMQ_DEFAULT_USER: minicloud
          RABBITMQ_DEFAULT_PASS: minicloud
        ports: ['5672:5672']
        options: >-
          --health-cmd="rabbitmq-diagnostics -q ping"
          --health-interval=10s --health-retries=12
    env:
      DB_HOST: 127.0.0.1
      RABBITMQ_URL: amqp://minicloud:minicloud@127.0.0.1:5672
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter "@minicloud/api..." build
      - run: pnpm --filter @minicloud/api migration:run
      - run: pnpm --filter @minicloud/api seed
      - run: pnpm --filter @minicloud/api seed # второй раз: seed обязан быть идемпотентным
      - run: pnpm --filter @minicloud/api migration:revert # down() тоже работает

  images:
    runs-on: ubuntu-latest
    needs: [checks, integration]
    if: github.ref == 'refs/heads/main'
    strategy:
      matrix:
        app: [api, worker, site, panel, support] # матрица по приложениям, не по версиям Node
    steps:
      - uses: actions/checkout@v4
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          context: .
          file: apps/${{ matrix.app }}/Dockerfile
          target: runtime
          push: true
          tags: ghcr.io/${{ github.repository }}/${{ matrix.app }}:${{ github.sha }}
          cache-from: type=gha,scope=${{ matrix.app }}
          cache-to: type=gha,mode=max,scope=${{ matrix.app }}
      - uses: aquasecurity/trivy-action@master # в реальном проекте закрепи версию
        with:
          image-ref: ghcr.io/${{ github.repository }}/${{ matrix.app }}:${{ github.sha }}
          severity: HIGH,CRITICAL
          exit-code: '1'
```

Что тут важно рассказать:

- **Матрица по версиям Node не нужна**: приложение, а не библиотека, работает ровно на одной версии (Node 22 в `engines` и в Dockerfile). Матрица по **приложениям** в job `images` — полезна: пять образов собираются параллельно.
- **Кэш pnpm** — `setup-node` с `cache: pnpm` кэширует store по хешу lockfile. Docker-слои — через `cache-from/cache-to type=gha`, потому что cache mount из Dockerfile на чистом раннере пустой.
- **Текущие e2e-тесты api** (`apps/api/test/app.e2e-spec.ts`) мокают MySQL и RabbitMQ и работают без сервисов. Job `integration` с service containers — следующий шаг: прогнать миграции на настоящем MySQL 8.4 (ловит расхождение SQL и сущностей) и идемпотентность seed.
- **`concurrency`** с `cancel-in-progress` — не тратить минуты раннера на устаревшие коммиты PR.
- **`permissions`** минимальные: по умолчанию токен workflow может слишком много.

Деплой отдельным workflow с `environment: production` — у GitHub Environments есть обязательные ревьюеры (ручной approve) и свои секреты на окружение.

## GitLab CI кратко

```yaml
# .gitlab-ci.yml
stages: [check, build, deploy]

default:
  image: node:22-alpine
  before_script:
    - corepack enable
    - pnpm config set store-dir .pnpm-store
    - pnpm install --frozen-lockfile
  cache:
    key:
      files: [pnpm-lock.yaml]
    paths: [.pnpm-store]

check:
  stage: check
  script:
    - pnpm lint
    - pnpm typecheck
    - pnpm test

image:api:
  stage: build
  image: docker:27
  services: [docker:27-dind]
  before_script: []
  script:
    - docker login -u $CI_REGISTRY_USER -p $CI_REGISTRY_PASSWORD $CI_REGISTRY
    - docker build -f apps/api/Dockerfile --target runtime -t $CI_REGISTRY_IMAGE/api:$CI_COMMIT_SHA .
    - docker push $CI_REGISTRY_IMAGE/api:$CI_COMMIT_SHA
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

deploy:prod:
  stage: deploy
  environment: production
  when: manual # ручной approve
  script:
    - ./deploy.sh $CI_COMMIT_SHA
```

Отличия от GitHub Actions: `stages` вместо `needs`-графа по умолчанию (хотя `needs` тоже есть), встроенный Container Registry и переменные `CI_REGISTRY_*`, Docker-in-Docker (`dind`) для сборки образов, `when: manual` для ручного шага, секреты — в CI/CD Variables с флагами `masked` и `protected`.

## Стратегии деплоя

| Стратегия          | Как                                                                    | Плюсы                                            | Минусы                                                              |
| ------------------ | ---------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------- |
| **Recreate**       | остановить старое, запустить новое                                     | просто                                           | простой (downtime)                                                  |
| **Rolling update** | заменять инстансы по одному/по N                                       | без простоя, без лишних ресурсов                 | старая и новая версии работают одновременно; откат тоже постепенный |
| **Blue-green**     | рядом поднять полное новое окружение (green), переключить трафик разом | мгновенное переключение и откат                  | x2 ресурсов; общая БД всё равно одна                                |
| **Canary**         | пустить 1–5% трафика на новую версию, смотреть метрики, расширять      | ловит проблемы на малой доле пользователей       | нужна маршрутизация по весам и хорошие метрики                      |
| **Feature flags**  | код выкатан, но выключен; включаем флагом для части пользователей      | релиз отделён от деплоя, мгновенное «выключение» | долг: флаги надо вычищать, комбинаторика                            |

```mermaid
flowchart LR
  LB["балансировщик"] -- "95%" --> V1["api v1 (×10)"]
  LB -- "5%" --> V2["api v2 canary (×1)"]
  V2 -. "метрики: 5xx, p99" .-> MON["мониторинг"]
```

::: tip Как сказать на собесе
«По умолчанию rolling update — это то, что делает Kubernetes Deployment. Для рискованных изменений — canary с автоматическим откатом по росту 5xx/латентности. Крупные фичи прячем за feature flag, чтобы деплой и релиз были разными событиями».
:::

### Особенности для MiniCloud

- **api** — stateless, rolling update безопасен. Нюанс — SSE-соединения: при остановке инстанса они рвутся, `EventSource` в панели переподключится сам к другому инстансу. Каждый инстанс api получает все события через свою эксклюзивную очередь, поэтому неважно, к какому подключился клиент.
- **worker** — при SIGTERM `enableShutdownHooks()` закрывает AMQP-соединение, неподтверждённые сообщения возвращаются в очередь и достаются другому воркеру. Обработчик идемпотентен (compare-and-set), поэтому повторная доставка безопасна.
- **Совместимость сообщений**: во время rolling update старый api публикует команды, которые читает новый worker, и наоборот. Формат сообщений в `packages/contracts/src/messaging.ts` должен меняться только добавлением необязательных полей.
- **Фронты** — новые файлы с хешами в `/assets/` и новый `index.html`. Пользователь со старой вкладкой может запросить старый чанк, которого уже нет: держат старые ассеты ещё какое-то время или ловят ошибку загрузки чанка и перезагружают страницу.

## Миграции БД при деплое

Главная проблема: во время rolling update **старый и новый код работают с одной схемой одновременно**. Значит, каждая миграция должна быть совместима и со старой, и с новой версией кода.

### Expand / contract (расширить / сжать)

Пример: переименовать колонку `servers.ip` в `ipv4`.

| Шаг         | Деплой         | Схема                              | Код                              |
| ----------- | -------------- | ---------------------------------- | -------------------------------- |
| 1. Expand   | релиз N        | `ADD COLUMN ipv4` (nullable)       | пишет в обе колонки, читает `ip` |
| 2. Backfill | фоновая задача | `UPDATE ... SET ipv4 = ip` батчами | —                                |
| 3. Switch   | релиз N+1      | —                                  | читает `ipv4`, пишет в обе       |
| 4. Contract | релиз N+2      | `DROP COLUMN ip`                   | только `ipv4`                    |

Правила обратной совместимости:

- **Безопасно**: добавить таблицу, добавить nullable-колонку или колонку с DEFAULT, добавить индекс (в MySQL 8 InnoDB — онлайн через `ALGORITHM=INPLACE, LOCK=NONE` для большинства случаев).
- **Опасно в одном релизе**: удалить/переименовать колонку, сменить тип, добавить `NOT NULL` без дефолта, ужесточить constraint.
- **Миграции перед кодом**: схема сначала расширяется, потом едет код, который ею пользуется. Удаление — только после того, как ни одна версия кода колонку не читает.
- **Большие таблицы**: `ALTER` на миллионах строк может блокировать запись; используют онлайн-DDL MySQL или инструменты `gh-ost` / `pt-online-schema-change`.
- **Backfill — батчами**, не одним `UPDATE` на всю таблицу (долгая транзакция, блокировки, лаг реплик).

### Где запускать

- Отдельным шагом пайплайна перед раскаткой или Job в Kubernetes — тот же принцип, что сервис `migrate` в compose MiniCloud.
- Никогда не `synchronize: true` и не «каждая реплика мигрирует при старте» — см. [ADR-0004](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0004-typeorm-migrations.md).
- `down()` пишут, но в проде откатывают чаще **новой прямой миграцией** (roll forward): `down()` после удаления колонки данные не вернёт.

Подробно про миграции — [TypeORM](/data/typeorm), про блокировки — [Транзакции](/data/transactions).

## Конфиги и секреты по окружениям

- **Конфиг — в переменных окружения**, код один для всех окружений. MiniCloud так и сделан: все настройки читаются из `process.env` в одном файле `config.ts`, у Nuxt — через `NUXT_*` в рантайме. Это пункт 12-factor «Config» — см. [Архитектура](/basics/architecture).
- **Не секреты** (URL, лимиты, фичефлаги) — в репозитории рядом с манифестами деплоя (`values-staging.yaml`, ConfigMap).
- **Секреты** (пароли БД, `JWT_ACCESS_SECRET`, ключи API) — в хранилище: GitHub/GitLab secrets для CI, Kubernetes Secret, HashiCorp Vault, облачный Secret Manager. Доступ по принципу наименьших привилегий, ротация.
- **Валидация конфига на старте**: не хватает обязательной переменной — процесс падает сразу, а не через час на первом запросе. В MiniCloud у всех переменных есть дефолты для песочницы; для прода стоит валидировать (например, zod-схемой или `ConfigModule` с `validationSchema` в Nest) и убрать дефолты у секретов.
- **Секреты в логах**: CI маскирует известные секреты, но не производные от них. Не выводить env целиком.
- **Разные секреты на окружение**: утечка staging-ключа не должна открывать prod.

## Откат (rollback)

1. **Откат образа** — передеплой предыдущего тега (git SHA). Работает, только если схема БД обратно совместима — ещё одна причина для expand/contract.
2. **Выключить feature flag** — самый быстрый откат, без деплоя.
3. **Roll forward** — быстрый фикс и новый деплой, если откат невозможен (миграция уже удалила данные).
4. **Автоматический откат** — canary/rolling с проверкой метрик: Kubernetes `kubectl rollout undo`, Argo Rollouts, Flagger.

```bash
kubectl rollout status deployment/api
kubectl rollout undo deployment/api                 # на предыдущую ревизию
kubectl set image deployment/api api=ghcr.io/acme/api:3f2a1c9
```

Чек-лист «готовы ли мы катить»: есть ли метрики/алерты на новую фичу, совместима ли миграция со старым кодом, знаем ли, на какой тег откатываться, есть ли feature flag.

## 12-factor кратко

Методология облачных приложений; полный разбор — в [Архитектуре](/basics/architecture). Для деплоя важнее всего: **III. Config** — в env; **V. Build, release, run** — строгое разделение (образ → образ + конфиг → запуск); **VI. Processes** — stateless; **IX. Disposability** — быстрый старт и graceful shutdown; **X. Dev/prod parity** — compose локально максимально похож на прод; **XI. Logs** — в stdout; **XII. Admin processes** — миграции как одноразовый процесс из того же образа (ровно `migrate` в MiniCloud).

## В MiniCloud

- CI/CD и деплоя в проекте **нет** — честно сказано в [docs/estimates.md](https://github.com/ScobarDen/minicloud/blob/main/docs/estimates.md). Зато всё для них готово: корневые скрипты `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` в [package.json](https://github.com/ScobarDen/minicloud/blob/main/package.json) запускаются из корня одной командой и сами собирают общие пакеты первыми.
- [apps/api/test/app.e2e-spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/test/app.e2e-spec.ts) — e2e без Docker (края замоканы), поэтому их можно гонять в CI без сервисов.
- [docker-compose.yml](https://github.com/ScobarDen/minicloud/blob/main/docker-compose.yml) — сервис `migrate` — та самая «admin process» из 12-factor, которая в CI/k8s станет отдельным шагом/Job.
- [apps/api/src/config.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/config.ts) — весь конфиг из env в одном месте.

Как рассказать: «CI бы собрал из четырёх корневых скриптов, плюс integration-job с MySQL и RabbitMQ как service containers, матрица по пяти образам с кэшем BuildKit в GHA, тег — SHA. Деплой — rolling для api и worker, миграции отдельной Job перед раскаткой по схеме expand/contract».

## Вопросы на собеседовании

::: details Чем Continuous Delivery отличается от Continuous Deployment?
Delivery — каждый зелёный коммит готов к выкладке, но выкатывает человек. Deployment — зелёный коммит уезжает в прод автоматически. Второе требует очень хороших тестов, мониторинга и автоматического отката.
:::

::: details Из каких шагов состоит ваш пайплайн?
Install с кэшем, параллельно lint, typecheck и тесты, затем build, сборка Docker-образов с тегом SHA, сканирование, push в registry, миграции и деплой в staging, smoke-тесты, ручной approve и прод. Дешёвые проверки раньше дорогих.
:::

::: details Почему образ нельзя пересобирать для каждого окружения?
Потому что тогда в прод едет не то, что тестировали: другие версии транзитивных зависимостей, другой базовый образ. Собираем один раз, тегируем SHA и продвигаем тот же артефакт, меняя только конфиг.
:::

::: details Как ускорить CI для монорепо?
Кэш store пакетного менеджера по хешу lockfile, кэш Docker-слоёв (`type=gha`/registry cache), параллельные job'ы, сборка только изменённых пакетов (`pnpm --filter "...[origin/main]"`, Turborepo/Nx), отмена устаревших прогонов.
:::

::: details Rolling, blue-green или canary?
Rolling — дефолт без простоя и без лишних ресурсов, но версии живут одновременно. Blue-green — мгновенное переключение и откат, но двойные ресурсы. Canary — малая доля трафика на новую версию с наблюдением метрик; лучше всего ловит проблемы, но требует маршрутизации и наблюдаемости.
:::

::: details Как деплоить, если в релизе миграция БД?
По схеме expand/contract: сначала обратно совместимое расширение схемы, потом код, потом backfill, и только через релиз — удаление старого. Миграции запускаются отдельным шагом до раскатки, не репликами приложения. Каждая миграция должна работать и со старым, и с новым кодом.
:::

::: details Как переименовать колонку без простоя?
Добавить новую колонку, писать в обе, перенести данные батчами, переключить чтение на новую, через релиз удалить старую. Прямой `RENAME COLUMN` сломает старые инстансы, которые ещё работают во время rolling update.
:::

::: details Как откатить релиз?
Передеплоить предыдущий тег образа или выключить feature flag. Если миграция уже необратимо изменила данные — roll forward с фиксом. Поэтому миграции и делают обратно совместимыми: тогда откат кода всегда безопасен.
:::

::: details Где хранить секреты?
В хранилище секретов: secrets CI, Kubernetes Secret (лучше с внешним провайдером), Vault, облачный Secret Manager. Не в репозитории, не в образе, не в логах. Разные значения на окружение и ротация.
:::

::: details Что такое feature flag и какие у него минусы?
Условие в коде, которое включает фичу для части пользователей без деплоя. Отделяет релиз от деплоя и даёт мгновенный откат. Минусы — технический долг (флаги забывают удалять), комбинаторный взрыв состояний и необходимость тестировать оба пути.
:::

::: details Что такое 12-factor app?
Набор принципов для облачных приложений: конфиг в env, stateless-процессы, зависимости явно, логи в stdout, быстрый старт и graceful shutdown, паритет dev и prod, админ-задачи как одноразовые процессы. MiniCloud им во многом следует: `config.ts` из env, `enableShutdownHooks`, `migrate` как одноразовый процесс.
:::

::: details Как обеспечить, чтобы во время rolling update ничего не потерялось?
Graceful shutdown: перестать принимать запросы, дождаться текущих, закрыть соединения. Readiness probe убирает инстанс из балансировки до остановки. Для очередей — ручной ack после работы, чтобы неподтверждённое сообщение вернулось другому воркеру, и идемпотентные обработчики.
:::

::: details Зачем нужен staging, если есть тесты?
Тесты не ловят проблемы интеграции с настоящей инфраструктурой: конфиги, сеть, права, миграции на копии реальных данных, производительность. Staging — максимально похожее на прод окружение для smoke-тестов и ручной проверки.
:::

::: details Как бы вы сделали CI для MiniCloud?
Job checks: pnpm с кэшем, `lint`, `typecheck`, `test`, `build`. Job integration: MySQL 8.4 и RabbitMQ как service containers, прогон миграций, seed дважды для проверки идемпотентности, `migration:revert`. Job images: матрица по пяти приложениям, `docker/build-push-action` с кэшем GHA, тег SHA, trivy. Деплой — отдельный workflow с environment и approve.
:::

## Шпаргалка

- CI = каждый push проверен; CD = delivery (кнопка) или deployment (авто).
- Пайплайн: install → lint/typecheck/test (параллельно) → build → docker build → scan → push → migrate → deploy → smoke.
- Один артефакт на все окружения, тег = git SHA.
- GitHub Actions: `pnpm/action-setup` + `setup-node cache: pnpm`, `services:` для MySQL/RabbitMQ, `docker/build-push-action` с `cache-from/to type=gha`, `concurrency` + `cancel-in-progress`.
- Матрица по версиям Node для приложения не нужна; по приложениям — да.
- Стратегии: recreate, rolling, blue-green, canary, feature flags.
- Миграции: expand → backfill → switch → contract; совместимы со старым и новым кодом; отдельный шаг, не реплики.
- Опасно: drop/rename колонки, смена типа, NOT NULL без дефолта в одном релизе.
- Конфиг в env, секреты в хранилище, валидация на старте, разные секреты на окружение.
- Откат: предыдущий тег / выключить флаг / roll forward.
- В MiniCloud CI/CD нет; есть корневые скрипты, e2e без Docker и `migrate` как admin process.

## Почитать

- [GitHub Docs: GitHub Actions](https://docs.github.com/en/actions)
- [GitLab Docs: CI/CD](https://docs.gitlab.com/ee/ci/)
- [pnpm: Continuous Integration](https://pnpm.io/continuous-integration)
- [Docker Docs: Cache management with GitHub Actions](https://docs.docker.com/build/ci/github-actions/cache/)
- [The Twelve-Factor App](https://12factor.net/ru/)
- [Kubernetes: Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
