# Docker

Docker упаковывает приложение со всем окружением в образ, который одинаково запускается у тебя, в CI и на проде. Fullstack-разработчик в вакансии с «Dockerfile + docker-compose.yml» должен уметь написать production-Dockerfile с нуля, объяснить каждую строку и ответить, почему образ весит 150 МБ, а не 1,5 ГБ.

## Контейнер vs виртуальная машина

**Виртуальная машина (VM)** эмулирует целый компьютер: гипервизор (hypervisor) запускает отдельное ядро ОС для каждой VM. **Контейнер** — это обычный процесс хоста, которому ядро Linux показывает «урезанный» мир. Своего ядра у контейнера нет.

Два механизма ядра, на которых всё держится:

- **Namespaces (пространства имён)** — изоляция того, что процесс _видит_. PID namespace: процесс думает, что он PID 1. Network namespace: свой сетевой интерфейс и свои порты. Mount namespace: своя файловая система. Ещё есть UTS (hostname), IPC, user (свой root, который на хосте не root).
- **Cgroups (control groups)** — ограничение того, сколько процесс может _потреблять_: CPU, память, I/O, число процессов. `docker run --memory=512m --cpus=1.5` — это cgroups.

Аналогия: VM — отдельный дом с фундаментом, контейнер — квартира в многоэтажке. Стены свои (namespaces), счётчики свои (cgroups), а фундамент и коммуникации (ядро) общие.

|           | Контейнер            | VM                            |
| --------- | -------------------- | ----------------------------- |
| Ядро      | общее с хостом       | своё                          |
| Старт     | миллисекунды–секунды | десятки секунд                |
| Размер    | десятки–сотни МБ     | гигабайты                     |
| Изоляция  | слабее (общее ядро)  | сильнее (граница гипервизора) |
| Плотность | сотни на хост        | десятки на хост               |

::: info Docker на Windows и macOS
Ядро Linux там не родное, поэтому Docker Desktop поднимает лёгкую Linux-VM (WSL2 на Windows) и контейнеры живут внутри неё. Отсюда грабли с bind mount и отслеживанием файлов — см. [Compose](/devops/compose).
:::

::: tip Как сказать на собесе
«Контейнер — это процесс, изолированный namespaces и ограниченный cgroups. Ядро общее, поэтому он лёгкий, но изоляция слабее, чем у VM. В облаке их часто комбинируют: клиенту дают VM, а внутри своей инфраструктуры гоняют контейнеры». Для Timeweb Cloud это особенно в тему: их VPS — это как раз VM на гипервизоре.
:::

## Образ vs контейнер

- **Образ (image)** — неизменяемый шаблон: набор слоёв файловой системы + метаданные (CMD, ENV, EXPOSE, USER).
- **Контейнер (container)** — запущенный (или остановленный) экземпляр образа: слои образа только для чтения + тонкий записываемый слой сверху.

Аналогия из кода: образ — класс, контейнер — экземпляр. Из одного образа `minicloud/api:latest` в MiniCloud запускаются два разных контейнера: `migrate` и `api`.

```bash
docker images                 # образы
docker ps -a                  # контейнеры, включая остановленные
docker run --name a1 nginx    # создать контейнер из образа и запустить
docker rm a1                  # удалить контейнер; образ остался
```

::: warning Подводный камень
Всё, что процесс записал в контейнер (не в том), пропадает при `docker rm`. Данные БД, загрузки пользователей — только в тома (volumes).
:::

## Слои и union filesystem

Каждая инструкция Dockerfile, меняющая файлы (`RUN`, `COPY`, `ADD`), создаёт новый **слой (layer)**. Слои складываются друг на друга через **union filesystem** (сейчас это драйвер `overlay2`): верхний слой «перекрывает» нижние, а контейнер видит итоговую склейку.

- Слои **переиспользуются** между образами: десять образов на `node:22-alpine` хранят базовый слой один раз.
- Удаление файла в верхнем слое не уменьшает образ: файл остаётся в нижнем слое, сверху просто кладётся «метка удаления» (whiteout).

```dockerfile
# Плохо: архив остался в слое 1, образ не похудел
RUN curl -o /tmp/big.tgz https://example.com/big.tgz
RUN tar xzf /tmp/big.tgz && rm /tmp/big.tgz

# Хорошо: скачали, распаковали и удалили в одном слое
RUN curl -o /tmp/big.tgz https://example.com/big.tgz \
 && tar xzf /tmp/big.tgz && rm /tmp/big.tgz
```

- **Copy-on-write**: когда контейнер меняет файл из слоя образа, файл копируется в его записываемый слой. Поэтому писать много в файловую систему контейнера медленно — для этого тома.

```bash
docker history minicloud/api:latest   # слои и их размер
```

## Кэш слоёв и порядок инструкций

Docker кэширует каждый шаг. Шаг берётся из кэша, если не изменились сама инструкция, родительский слой и (для `COPY`/`ADD`) содержимое копируемых файлов. Как только один шаг промахнулся мимо кэша — **все следующие пересобираются**.

Главное правило: **то, что меняется редко, — выше; то, что часто, — ниже**.

```dockerfile
# Плохо: любая правка в src ломает кэш npm ci
COPY . .
RUN npm ci
RUN npm run build

# Хорошо: npm ci пересобирается только при изменении lockfile
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
```

В MiniCloud это сделано через отдельную стадию `deps`: туда копируются только `package.json`, `pnpm-lock.yaml` и `pnpm-workspace.yaml`, и скачивание пакетов кэшируется, пока не поменялся lockfile.

::: warning Подводный камень
`RUN apt-get update` в отдельном слое закэшируется навсегда, и через полгода `apt-get install` будет ставить пакеты по устаревшему индексу. Всегда `RUN apt-get update && apt-get install -y ... && rm -rf /var/lib/apt/lists/*` одной командой.
:::

## Инструкции Dockerfile

### FROM

Базовый образ. Может быть несколько `FROM` — это multi-stage. `AS name` даёт стадии имя.

```dockerfile
ARG NODE_VERSION=22-alpine
FROM node:${NODE_VERSION} AS base
```

Закрепляй версию: `node:22-alpine`, а не `node:latest`. Для полной воспроизводимости — по digest: `node:22-alpine@sha256:...`.

### WORKDIR

Рабочая директория для следующих `RUN`, `COPY`, `CMD`. Создаётся, если её нет. Не пиши `RUN cd /app` — `cd` живёт только внутри одного `RUN`.

### COPY vs ADD

|                                 | `COPY`       | `ADD`                        |
| ------------------------------- | ------------ | ---------------------------- |
| Копирует файлы из контекста     | да           | да                           |
| Распаковывает локальные `.tar*` | нет          | да                           |
| Качает по URL                   | нет          | да                           |
| Рекомендация                    | по умолчанию | только если нужна распаковка |

```dockerfile
COPY --from=build --chown=node:node /out ./   # из другой стадии, сразу с владельцем
```

`--chown` важен: без него файлы принадлежат root, и `USER node` не сможет в них писать.

### RUN

Выполняет команду при **сборке** и коммитит результат как слой. Две формы:

```dockerfile
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate   # shell-форма: /bin/sh -c "..."
RUN ["pnpm", "fetch"]                                              # exec-форма: без shell
```

### ENV vs ARG

|                    | `ARG`                              | `ENV`                                |
| ------------------ | ---------------------------------- | ------------------------------------ |
| Когда доступна     | только во время сборки             | при сборке и в запущенном контейнере |
| Как задать снаружи | `docker build --build-arg X=1`     | `docker run -e X=1` (перекрывает)    |
| Попадает в образ   | нет (но видна в `docker history`!) | да, в метаданные                     |
| Пример             | `NODE_VERSION`, версия пакета      | `NODE_ENV`, `PORT`                   |

```dockerfile
ARG NODE_VERSION=22-alpine        # до FROM — для подстановки в FROM
FROM node:${NODE_VERSION}
ENV NODE_ENV=production
```

::: danger Секреты
Ни `ARG`, ни `ENV` не годятся для секретов: `ENV` лежит в метаданных образа, `ARG` виден в `docker history`. Для секретов сборки — `RUN --mount=type=secret` (ниже).
:::

### EXPOSE

**Документация**, а не открытие порта. Говорит «процесс слушает 3000». Реально порт на хост пробрасывает `docker run -p 3000:3000` или `ports:` в compose. Внутри сети compose контейнеры и так видят все порты друг друга.

### USER

От чьего имени выполняются следующие `RUN` и итоговый процесс. В официальном образе `node` уже есть пользователь `node` (uid 1000).

```dockerfile
USER node
```

### CMD vs ENTRYPOINT

- `ENTRYPOINT` — что запускать всегда (исполняемый файл).
- `CMD` — аргументы по умолчанию (или вся команда, если `ENTRYPOINT` нет). Легко переопределяется: `docker run image other-cmd` или `command:` в compose.

```dockerfile
ENTRYPOINT ["node"]
CMD ["dist/main.js"]
# docker run img            -> node dist/main.js
# docker run img seed.js    -> node seed.js
```

В MiniCloud `ENTRYPOINT` нет, только `CMD ["node", "dist/main.js"]` — поэтому сервис `migrate` в compose просто подменяет `command` на `sh -c 'typeorm migration:run ... && node dist/database/seed.js'`.

### Exec vs shell форма, PID 1 и сигналы

```dockerfile
CMD ["node", "dist/main.js"]   # exec-форма: node — это PID 1
CMD node dist/main.js           # shell-форма: PID 1 — /bin/sh -c, node — его ребёнок
```

Почему это важно:

1. `docker stop` шлёт **SIGTERM** процессу с PID 1, ждёт 10 секунд, потом **SIGKILL**.
2. В shell-форме PID 1 — это `sh`, который **не пробрасывает** SIGTERM ребёнку. Node сигнал не получает, не закрывает соединения, через 10 секунд его убивают — потерянные запросы и незавершённые транзакции.
3. Даже в exec-форме у PID 1 особый статус: ядро **не применяет действие по умолчанию** для сигналов, на которые процесс не повесил обработчик. Node без `process.on('SIGTERM')` как PID 1 просто проигнорирует SIGTERM.
4. PID 1 должен «пожинать» осиротевших потомков (reap zombies). Node этого не делает.

Решения: exec-форма + явный обработчик SIGTERM в приложении; для зомби — `docker run --init` / `init: true` в compose (запускает `tini` как PID 1).

::: warning Подводный камень
`CMD ["npm", "start"]` — npm тоже плохо пробрасывает сигналы. В production-образе запускай `node` напрямую.
:::

### HEALTHCHECK

Команда, по которой Docker решает, здоров ли контейнер (`healthy` / `unhealthy`).

```dockerfile
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
```

Сам Docker unhealthy-контейнер **не перезапускает** (это делают оркестраторы), но compose использует статус в `depends_on: condition: service_healthy`. В MiniCloud healthcheck описан не в Dockerfile, а в `docker-compose.yml` — это равнозначно, compose-вариант перекрывает Dockerfile.

### LABEL

Метаданные образа: автор, ревизия git, ссылка на репо. Стандартные ключи — OCI annotations:

```dockerfile
LABEL org.opencontainers.image.source="https://github.com/ScobarDen/minicloud" \
      org.opencontainers.image.revision="$GIT_SHA"
```

## Multi-stage сборка

Одна стадия — один `FROM`. Финальный образ содержит **только последнюю (или выбранную через `--target`) стадию**; остальные — строительные леса. Компилятор, dev-зависимости, исходники остаются в промежуточных стадиях и в прод не попадают.

### Полный разбор apps/api/Dockerfile

Это эталонный Dockerfile проекта; worker, site, panel и support повторяют его структуру.

```mermaid
flowchart LR
  B["base: node:22-alpine + pnpm"] --> D["deps: pnpm fetch по lockfile"]
  D --> BU["build: install --offline, nest build, pnpm deploy --prod"]
  BU --> DEV["dev: pnpm dev (hot reload)"]
  BU -->|"COPY из build: /out"| R["runtime: чистый node:22-alpine + /out"]
```

**Стадия `base`**:

```dockerfile
# syntax=docker/dockerfile:1.7
ARG NODE_VERSION=22-alpine
FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo
```

- `# syntax=docker/dockerfile:1.7` — явно включает свежий синтаксис BuildKit (нужен для `--mount`).
- `ARG NODE_VERSION` до `FROM` — версия Node меняется в одном месте для всех стадий.
- `npm_config_store_dir=/pnpm/store` — фиксирует, где pnpm держит content-addressable store, чтобы на этот путь нацелить cache mount.
- `corepack` входит в Node и ставит ровно ту версию pnpm, что в `packageManager` корневого `package.json`. Без `npm i -g pnpm` и без дрейфа версий.

**Стадия `deps`**:

```dockerfile
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch
```

- Копируются **только** манифест и lockfile. Слой пересобирается лишь при изменении зависимостей.
- `pnpm fetch` скачивает пакеты по одному lockfile, ему не нужны `package.json` приложений. Это идеально для монорепо: не надо копировать пять `package.json` по одному.
- `--mount=type=cache` — store переживает сборки на этой машине. Даже если lockfile изменился, скачаются только новые пакеты. И `id=pnpm-store` общий для всех пяти Dockerfile — пакет, скачанный для api, переиспользуется worker'ом.

**Стадия `build`**:

```dockerfile
FROM deps AS build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/api..."
RUN pnpm --filter "@minicloud/api..." build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @minicloud/api deploy --prod /out
```

- `COPY . .` — весь репозиторий (отфильтрованный `.dockerignore`). Контекст сборки — корень монорепо, потому что api нужен `packages/contracts`.
- `--offline` — сеть не нужна, всё уже в store. `--frozen-lockfile` — упасть, если lockfile не соответствует манифестам (а не молча его обновить).
- `--filter "@minicloud/api..."` — три точки после имени значат «api и все его workspace-зависимости». Ставятся и собираются только они, не фронты.
- `build` с фильтром собирает в порядке графа: сначала `contracts`, потом api.
- **`pnpm deploy --prod /out`** — ключевой шаг. Он копирует пакет api в `/out` с **только production-зависимостями** (без jest, Nest CLI, TypeScript), а workspace-пакеты (`@minicloud/contracts`) кладёт как настоящие папки вместо симлинков. Получается самодостаточная папка, которую можно перенести в чистый образ.

**Стадия `dev`**:

```dockerfile
FROM build AS dev
ENV NODE_ENV=development
CMD ["pnpm", "--filter", "@minicloud/api", "dev"]
```

Используется только `docker-compose.dev.yml` (`target: dev`): все dev-зависимости на месте, исходники подменяются bind mount'ом, `nest start --watch` перезапускает приложение на каждую правку.

**Стадия `runtime`**:

```dockerfile
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
```

- Чистый `node:22-alpine` с нуля: никакого pnpm, исходников TypeScript, кэша, dev-зависимостей.
- `--chown=node:node` + `USER node` — процесс не root.
- `CMD` в exec-форме — node будет PID 1 и получит SIGTERM напрямую.

::: tip Как сказать на собесе
«У нас пять стадий: base с закреплённым pnpm через corepack, deps качает пакеты по lockfile в cache mount, build ставит офлайн только нужный пакет с зависимостями, компилирует и через `pnpm deploy --prod` выкладывает самодостаточную папку, dev — для hot reload в compose, runtime — чистый alpine с этой папкой от пользователя node. В итоге ни компилятора, ни исходников, ни dev-зависимостей в проде».
:::

## BuildKit и `--mount=type=cache`

**BuildKit** — сборщик Docker по умолчанию (с Docker 23). Умеет параллельно собирать независимые стадии, пропускать неиспользуемые, монтировать кэш и секреты.

Виды `RUN --mount`:

| Тип           | Зачем                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------- |
| `type=cache`  | постоянная папка между сборками (store pnpm, `~/.npm`, `~/.cache/go-build`), в слой не попадает |
| `type=secret` | файл с секретом только на время одного `RUN`, в слой не попадает                                |
| `type=bind`   | примонтировать файлы из контекста или другой стадии без `COPY`                                  |
| `type=ssh`    | проброс ssh-агента (приватные git-зависимости)                                                  |

```dockerfile
RUN --mount=type=cache,target=/root/.npm npm ci
```

::: warning Подводный камень
Cache mount живёт **на машине сборки**. В CI на чистом раннере он пустой; для переноса кэша между запусками CI нужен `--cache-from`/`--cache-to` (например, `type=gha` в GitHub Actions) — см. [CI/CD](/devops/ci-deploy).
:::

## .dockerignore

Перед сборкой Docker отправляет демону **контекст сборки (build context)** — по умолчанию всю папку. `.dockerignore` исключает лишнее: быстрее отправка, нет случайных секретов в образе, `COPY . .` не ломает кэш из-за посторонних файлов.

Файл MiniCloud:

```text
**/node_modules
**/dist
**/.output
**/.nuxt
**/.nitro
**/coverage
.git
.env
docs
*.md
```

- `node_modules` с хоста собраны под другую ОС (Windows/macOS), в Linux-контейнере они бесполезны и огромны.
- `dist`, `.output` — пересоздаются внутри образа.
- `.env` — секреты не должны попасть в образ через `COPY . .`.

::: warning Подводный камень
`*.md` без `**/` совпадает только с файлами в корне контекста. Поэтому сейчас папка `study/` с этим учебником уходит в контекст сборки, и правка любой главы инвалидирует слой `COPY . .` в стадии `build`. Улучшение на одну строку: добавить `study` в `.dockerignore`. Хороший пример для ответа «что бы улучшил».
:::

## Размер образа: alpine vs slim vs distroless

| База                                  | Размер (Node) | libc           | Shell        | Когда                                |
| ------------------------------------- | ------------- | -------------- | ------------ | ------------------------------------ |
| `node:22`                             | ~1 ГБ         | glibc          | да           | почти никогда в проде                |
| `node:22-slim`                        | ~200 МБ       | glibc (Debian) | да           | нативные модули, которым нужен glibc |
| `node:22-alpine`                      | ~150 МБ       | musl           | да (busybox) | по умолчанию, как в MiniCloud        |
| `gcr.io/distroless/nodejs22-debian12` | ~120 МБ       | glibc          | **нет**      | максимальная безопасность            |

- **musl vs glibc**: некоторые нативные модули (bcrypt, sharp, старый node-sass) под alpine надо собирать из исходников или искать musl-сборки. MiniCloud использует `bcryptjs` — чистый JS, проблемы нет.
- **Distroless**: нет shell и пакетного менеджера — меньше поверхность атаки, но `docker exec sh` не сработает, и healthcheck через `wget` тоже (нужен свой бинарь или HTTP-проверка из оркестратора).

Как уменьшить образ: multi-stage, только prod-зависимости, `.dockerignore`, чистка кэшей в том же `RUN`, маленькая база.

## Безопасность образов

1. **Не root.** `USER node`. Если в приложении RCE, атакующий получает права `node`, а не root в контейнере (и через неудачную настройку — на хосте). В требованиях MiniCloud прямо записано: «Ни один контейнер не запускается от root».
2. **Секреты не в образе.** Не `COPY .env`, не `ENV API_KEY=...`, не `ARG NPM_TOKEN`. Секреты — в рантайме через переменные окружения/secret-хранилище оркестратора. Для секретов **сборки** (токен приватного npm-реестра):

```dockerfile
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc pnpm install
```

```bash
docker build --secret id=npmrc,src=$HOME/.npmrc .
```

3. **Сканирование уязвимостей.** Trivy (или Docker Scout, Grype) проверяет пакеты ОС и npm-зависимости по базам CVE:

```bash
trivy image minicloud/api:latest
trivy image --severity HIGH,CRITICAL --exit-code 1 minicloud/api:latest   # для CI
```

4. **Минимальная база и закреплённые версии**, регулярная пересборка для патчей базового образа.
5. **Read-only файловая система** в рантайме: `docker run --read-only --tmpfs /tmp`.

## Теги и реестр

- Полное имя: `registry/namespace/repo:tag`, например `ghcr.io/acme/minicloud-api:1.4.2`. Без реестра подразумевается Docker Hub.
- **Тег изменяем**: `latest` сегодня и завтра — разные образы. В проде деплой по неизменяемому тегу (git SHA, semver) или по digest `@sha256:...`.
- `latest` — просто тег по умолчанию, а не «последняя версия».

```bash
docker build -t minicloud/api:1.0.0 -f apps/api/Dockerfile .
docker tag minicloud/api:1.0.0 ghcr.io/acme/minicloud-api:1.0.0
docker login ghcr.io
docker push ghcr.io/acme/minicloud-api:1.0.0
```

Реестры: Docker Hub, GitHub Container Registry (ghcr.io), GitLab Container Registry, облачные (у облачных провайдеров обычно есть свой Container Registry).

## Частые команды

```bash
# сборка
docker build -t minicloud/api:dev -f apps/api/Dockerfile .
docker build --target dev -t minicloud/api:dev -f apps/api/Dockerfile .
docker build --no-cache ...                 # игнорировать кэш

# запуск: -p host:container, -e переменная, -v bind mount или именованный том,
# --rm удалить контейнер после остановки
docker run -d --rm --name api \
  -p 3000:3000 \
  -e DB_HOST=mysql -e NODE_ENV=production \
  --env-file .env \
  -v "$(pwd)/data:/app/data" \
  -v uploads:/app/uploads \
  minicloud/api:latest

# наблюдение и отладка
docker ps                                   # запущенные
docker logs -f --tail 100 api               # логи (stdout/stderr процесса)
docker exec -it api sh                      # shell внутри (в alpine нет bash)
docker inspect api                          # всё: IP, mounts, env, health
docker inspect --format '{{.State.Health.Status}}' api
docker stats                                # CPU/память в реальном времени

# уборка
docker stop api && docker rm api
docker image prune                          # висячие образы
docker system prune -a --volumes            # ВСЁ неиспользуемое, включая тома (осторожно)
docker system df                            # сколько места занято
```

## Node.js в контейнере

### Сигналы и graceful shutdown

**Graceful shutdown** — при SIGTERM перестать принимать новые запросы, дождаться текущих, закрыть соединения с БД и брокером, выйти с кодом 0.

```ts
const server = app.listen(3000);
process.on('SIGTERM', () => {
  server.close(async () => {
    await db.destroy();
    await amqpConnection.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 9000).unref(); // успеть до SIGKILL
});
```

В NestJS это одна строка `app.enableShutdownHooks()`: Nest вешает обработчики SIGTERM/SIGINT и вызывает хуки `OnModuleDestroy`/`OnApplicationShutdown`. Заодно это решает проблему «PID 1 игнорирует сигналы без обработчика».

### NODE_ENV

`NODE_ENV=production` в runtime-стадии: Express и многие библиотеки включают оптимизации и выключают отладочный вывод, `pnpm install`/`npm ci` по умолчанию не ставят devDependencies. Но это не замена `--prod`: зависимости в MiniCloud отсекает `pnpm deploy --prod`.

### Память

Node не всегда видит лимит cgroup так, как ты ждёшь. Явно ограничивай кучу: `NODE_OPTIONS=--max-old-space-size=384` при лимите контейнера 512 МБ — иначе OOM killer убьёт процесс до того, как сработает GC.

### Логи

Пиши в stdout/stderr, не в файлы. Docker и оркестратор сами собирают поток (`docker logs`). Это пункт 12-factor про логи — [Архитектура](/basics/architecture).

## SPA за nginx-unprivileged

Vue/React SPA после `vite build` — это просто статика (HTML, JS, CSS). Node в рантайме не нужен, её раздаёт nginx.

### Разбор apps/panel/Dockerfile

Стадии `base`, `deps`, `build`, `dev` такие же, как у api, только `pnpm --filter "@minicloud/panel..." build` выполняет `vite build` в `apps/panel/dist`. Без `pnpm deploy` — node_modules в рантайме не нужны. Runtime:

```dockerfile
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY apps/panel/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/panel/dist /usr/share/nginx/html
EXPOSE 8080
```

- `nginx-unprivileged` запускает nginx не от root. Цена: порты ниже 1024 требуют root, поэтому слушаем **8080**, а compose мапит `8081:8080`.
- В итоговом образе нет ни Node, ни исходников — только nginx и бандл.

### Разбор nginx.conf

```nginx
server {
    listen 8080;
    root /usr/share/nginx/html;

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location /api/ {
        proxy_pass http://api:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
    }

    location / {
        try_files $uri /index.html;
    }
}
```

- **`/assets/` с `immutable`**: Vite кладёт в имена файлов хеш содержимого (`index-a1b2c3.js`). Новая сборка — новые имена, поэтому старые можно кэшировать год. А `index.html` не кэшируется надолго, иначе пользователь не увидит новую версию.
- **`try_files $uri /index.html`** — SPA fallback. `/servers/42` — не файл на диске; nginx отдаёт `index.html`, а Vue Router по URL рисует нужную страницу. Без этого F5 на любой странице кроме `/` даёт 404.
- **Прокси `/api/`**: браузер ходит на тот же origin (`localhost:8081`), nginx пересылает в `api:3000` по внутренней сети compose. Плюсы: нет CORS, URL api не вшит в бандл, один образ работает в любом окружении.
- **Настройки для SSE** (`/api/v1/servers/stream`):
  - `proxy_buffering off` — без этого nginx копит ответ в буфере и отдаёт события пачками или только при закрытии соединения. Живые статусы перестают быть живыми.
  - `proxy_http_version 1.1` + `Connection ''` — держать keep-alive соединение с upstream (по умолчанию nginx ходит в upstream по HTTP/1.0 с `Connection: close`).
  - `proxy_read_timeout 1h` — по умолчанию 60 секунд тишины, и nginx рвёт соединение.
- `X-Forwarded-*` — чтобы api знал реальный IP клиента и протокол.

::: warning Подводный камень
nginx резолвит имя `api` в `proxy_pass` **при старте**. Если контейнера `api` ещё нет, nginx упадёт с `host not found in upstream`. Поэтому в compose у panel стоит `depends_on: api: condition: service_healthy`. В динамических окружениях используют `resolver 127.0.0.11` + переменную в `proxy_pass`.
:::

## Nuxt runtime-образ (.output)

`nuxt build` собирает сервер **Nitro** в самодостаточную папку `.output`: `server/index.mjs` (бандл сервера), `server/node_modules` (только то немногое, что не удалось забандлить), `public/` (статика). Поэтому runtime-стадия `apps/site/Dockerfile` не делает ни `pnpm install`, ни `pnpm deploy`:

```dockerfile
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/site/.output ./.output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
```

- `HOST=0.0.0.0` — слушать все интерфейсы. Если сервер в контейнере слушает `127.0.0.1`, он доступен только изнутри самого контейнера, и проброс порта не поможет.
- Конфиг в рантайме — через env `NUXT_*`: `NUXT_API_INTERNAL_URL=http://api:3000` переопределяет `runtimeConfig.apiInternalUrl`. Один образ на все окружения, без пересборки.

## В MiniCloud

- [apps/api/Dockerfile](https://github.com/ScobarDen/minicloud/blob/main/apps/api/Dockerfile) — эталон: пять стадий, `pnpm fetch` + cache mount, `pnpm deploy --prod`, `USER node`. Этот файл стоит уметь рассказать построчно.
- [apps/worker/Dockerfile](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/Dockerfile) — то же самое, но без `EXPOSE`: воркеру порт не нужен.
- [apps/panel/Dockerfile](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/Dockerfile) и [apps/panel/nginx.conf](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/nginx.conf) — SPA за nginx-unprivileged с прокси и SSE; [apps/support](https://github.com/ScobarDen/minicloud/blob/main/apps/support/nginx.conf) — тот же конфиг для React.
- [apps/site/Dockerfile](https://github.com/ScobarDen/minicloud/blob/main/apps/site/Dockerfile) — Nuxt: в рантайм идёт только `.output`.
- [.dockerignore](https://github.com/ScobarDen/minicloud/blob/main/.dockerignore) — общий для всех, контекст — корень монорепо.
- [apps/api/src/main.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/main.ts) и [apps/worker/src/main.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/main.ts) — `app.enableShutdownHooks()`: по SIGTERM закрываются соединения с MySQL и RabbitMQ; у воркера неподтверждённые сообщения возвращаются в очередь.

Чего нет и что бы добавил: `HEALTHCHECK` в самих Dockerfile (сейчас только в compose), `init: true`/tini для dev-стадий, где PID 1 — `pnpm`, `LABEL` с git SHA, сканирование trivy в CI, `study` в `.dockerignore`.

## Вопросы на собеседовании

::: details Чем контейнер отличается от виртуальной машины?
VM эмулирует железо и запускает своё ядро поверх гипервизора. Контейнер — процесс хоста, изолированный namespaces (что видит) и ограниченный cgroups (сколько потребляет); ядро общее. Поэтому контейнер стартует за доли секунды и весит мегабайты, но изоляция слабее: уязвимость ядра бьёт по всем контейнерам хоста.
:::

::: details Что такое namespaces и cgroups?
Namespaces — механизм ядра Linux, дающий процессу свой взгляд на систему: свои PID, сеть, точки монтирования, hostname, пользователей. Cgroups ограничивают и учитывают ресурсы группы процессов: CPU, память, I/O. Docker — по сути удобная обёртка над ними плюс формат образов.
:::

::: details Чем образ отличается от контейнера?
Образ — неизменяемый набор слоёв и метаданных. Контейнер — запущенный экземпляр: слои образа read-only плюс тонкий записываемый слой. Из одного образа можно запустить сколько угодно контейнеров, как в MiniCloud `api` и `migrate` из `minicloud/api:latest`.
:::

::: details Как работает кэш слоёв и почему важен порядок инструкций?
Каждый шаг кэшируется по инструкции, родительскому слою и содержимому копируемых файлов. Промах на одном шаге пересобирает все следующие. Поэтому сначала копируем lockfile и ставим зависимости, потом копируем исходники — правка кода не вызывает переустановку пакетов.
:::

::: details COPY или ADD?
По умолчанию `COPY`: он просто копирует. `ADD` ещё распаковывает локальные tar-архивы и умеет качать по URL — это неявное поведение, которое легко получить случайно. `ADD` — только когда нужна именно распаковка.
:::

::: details ARG vs ENV?
`ARG` существует только во время сборки, задаётся `--build-arg`. `ENV` попадает в образ и видна запущенному процессу. Ни то ни другое не для секретов: `ENV` в метаданных, `ARG` в `docker history`. Секреты сборки — `RUN --mount=type=secret`.
:::

::: details CMD vs ENTRYPOINT?
`ENTRYPOINT` — исполняемый файл, `CMD` — аргументы по умолчанию к нему (или вся команда, если entrypoint нет). `CMD` легко переопределить при запуске, `ENTRYPOINT` — только через `--entrypoint`. Типичный паттерн: `ENTRYPOINT ["node"]`, `CMD ["dist/main.js"]`.
:::

::: details Exec-форма vs shell-форма и почему это важно для сигналов?
В exec-форме (`["node","main.js"]`) твой процесс — PID 1 и сам получает SIGTERM от `docker stop`. В shell-форме PID 1 — `sh`, он сигнал не пробрасывает, приложение не завершается штатно и через 10 секунд получает SIGKILL. Плюс PID 1 игнорирует сигналы без явного обработчика, поэтому в Node нужен `process.on('SIGTERM')` или `enableShutdownHooks()` в Nest.
:::

::: details Что делает EXPOSE?
Только документирует порт и даёт подсказку для `docker run -P`. Публикует порт на хост `-p host:container` или `ports:` в compose. Внутри одной docker-сети контейнеры видят друг друга на любых портах без EXPOSE.
:::

::: details Зачем multi-stage сборка?
Чтобы собирать с полным toolchain, а в прод отдать только результат. В MiniCloud build-стадия содержит TypeScript, Nest CLI, jest и исходники всех пакетов, а runtime — чистый alpine с скомпилированным JS и prod-зависимостями из `pnpm deploy --prod`. Образ в разы меньше и без лишней поверхности атаки.
:::

::: details Что делает `pnpm deploy --prod` и почему не просто скопировать node_modules?
В pnpm-монорепо `node_modules` состоят из симлинков в общий store и на соседние workspace-пакеты — скопировать их в другой образ нельзя, ссылки разорвутся. `pnpm deploy` собирает в отдельную папку один пакет с реальными файлами только prod-зависимостей, включая workspace-пакеты вроде `@minicloud/contracts`. Эту папку и копируем в runtime.
:::

::: details Что даёт `RUN --mount=type=cache`?
Постоянную папку между сборками, которая не попадает в слой образа. В MiniCloud туда смонтирован store pnpm: при изменении lockfile докачиваются только новые пакеты, а не все заново. В CI на чистом раннере такой кэш пуст, нужен экспорт кэша (`--cache-to type=gha`).
:::

::: details Как уменьшить размер образа?
Multi-stage, маленькая база (alpine/slim/distroless), только prod-зависимости, `.dockerignore`, очистка кэшей пакетного менеджера в том же `RUN`, где они появились. Проверять через `docker history` и инструмент `dive`.
:::

::: details Alpine, slim или distroless?
Alpine самый маленький с shell, но на musl — нативные модули могут не собраться. Slim — Debian с glibc, совместимее, чуть больше. Distroless — без shell и пакетного менеджера: безопаснее, но не зайдёшь внутрь через `exec sh`. По умолчанию alpine, если нет нативных зависимостей.
:::

::: details Почему контейнер не должен работать от root?
Root в контейнере — это uid 0 на ядре хоста; при уязвимости рантайма или неудачном монтировании (`docker.sock`, системные папки) это root на хосте. `USER node` ограничивает ущерб от RCE в приложении правами обычного пользователя. В MiniCloud все пять собственных образов, включая nginx, работают не от root.
:::

::: details Как передать секрет при сборке?
`RUN --mount=type=secret,id=npmrc,target=/root/.npmrc pnpm install` и `docker build --secret id=npmrc,src=~/.npmrc`. Файл доступен только этому `RUN` и не попадает ни в слой, ни в историю. Рантайм-секреты — через env/secret-хранилище, не через образ.
:::

::: details Почему в SPA-образе нужен `try_files $uri /index.html`?
Роутинг SPA в history-режиме: `/servers/42` — путь для Vue Router, а не файл на диске. Без fallback nginx вернёт 404 при перезагрузке страницы или переходе по прямой ссылке. С fallback отдаётся `index.html`, а роутер сам рисует нужный экран.
:::

::: details Почему SSE через nginx может «не работать» и как чинить?
По умолчанию nginx буферизует ответ upstream и отдаёт клиенту порциями, а ещё ходит в upstream по HTTP/1.0 и рвёт соединение через 60 секунд тишины. Для SSE нужны `proxy_buffering off`, `proxy_http_version 1.1`, `Connection ''` и большой `proxy_read_timeout` — ровно так в `apps/panel/nginx.conf`.
:::

::: details Почему тег latest — плохая идея для деплоя?
Тег изменяем: `latest` указывает на разные образы в разное время, а на разных нодах может оказаться разный `latest`. Откат невозможен — непонятно, на что откатываться. Деплоят по неизменяемому тегу (git SHA, semver) или по digest.
:::

::: details Как отладить падающий контейнер?
`docker ps -a` — код выхода; `docker logs` — вывод; `docker inspect` — env, mounts, health; `docker run -it --entrypoint sh image` — зайти в образ без запуска приложения; `docker exec -it name sh` — в живой контейнер. Код 137 — SIGKILL, часто OOM.
:::

## Шпаргалка

- Контейнер = процесс + namespaces (видимость) + cgroups (ресурсы); ядро общее.
- Образ — слои read-only; контейнер — образ + записываемый слой. Данные — в тома.
- Каждый `RUN`/`COPY`/`ADD` — слой; удаление в следующем слое не уменьшает образ.
- Кэш: промах на шаге → пересборка всех следующих. Сначала lockfile + install, потом исходники.
- `COPY` по умолчанию, `ADD` только для распаковки. `--chown` при `COPY`.
- `ARG` — сборка, `ENV` — рантайм; секреты — `--mount=type=secret`.
- `EXPOSE` — документация; публикует `-p host:container`.
- Exec-форма `CMD ["node","x.js"]` → node = PID 1 → получает SIGTERM; нужен обработчик (`enableShutdownHooks`).
- `docker stop` = SIGTERM, 10 с, SIGKILL. Код 137 = SIGKILL/OOM.
- MiniCloud api: base → deps (`pnpm fetch` + cache mount) → build (`install --offline --filter`, build, `deploy --prod`) → dev → runtime (`USER node`).
- nginx для SPA: `try_files $uri /index.html`; для SSE: `proxy_buffering off`, HTTP/1.1, длинный `proxy_read_timeout`.
- nginx-unprivileged слушает 8080 (порты меньше 1024 требуют root).
- Nuxt: в рантайм только `.output`, `HOST=0.0.0.0`, конфиг через `NUXT_*`.
- Деплой по неизменяемому тегу/digest, не по `latest`. Сканировать trivy.

## Почитать

- [Docker Docs: Dockerfile reference](https://docs.docker.com/reference/dockerfile/)
- [Docker Docs: Build best practices](https://docs.docker.com/build/building/best-practices/)
- [Docker Docs: Multi-stage builds](https://docs.docker.com/build/building/multi-stage/)
- [pnpm: Working with Docker](https://pnpm.io/docker)
- [Node.js Docker best practices (nodejs/docker-node)](https://github.com/nodejs/docker-node/blob/main/docs/BestPractices.md)
- [Trivy](https://trivy.dev/)
