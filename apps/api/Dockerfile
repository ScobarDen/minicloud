# syntax=docker/dockerfile:1.7
# Образ apps/api. Его же использует одноразовый сервис `migrate` в
# docker-compose.yml (тот же код, другая команда). Контекст сборки — корень
# репозитория: `docker build -f apps/api/Dockerfile .`
#
# Зачем multi-stage: сборке нужен весь toolchain (TypeScript, Nest CLI,
# dev-зависимости, исходники всех пакетов workspace), а в runtime нужны только
# скомпилированный JS и production node_modules. Каждая стадия начинается с
# чистого образа и копирует из предыдущей только то, что ей нужно, поэтому
# итоговый образ в несколько раз меньше и не содержит исходников и компиляторов.

# Единственное место, где меняется версия Node для всех стадий.
ARG NODE_VERSION=22-alpine

# ---- base: Node + точная версия pnpm из поля "packageManager" в package.json
FROM node:${NODE_VERSION} AS base
# Здесь pnpm хранит content-addressable store; ниже на него нацелен cache mount.
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH=$PNPM_HOME:$PATH
# corepack входит в Node и ставит закреплённую версию pnpm без глобального npm install.
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

# ---- deps: скачивание всех пакетов, перечисленных в lockfile
FROM base AS deps
# Только lockfile и манифест workspace: этот слой (медленное скачивание)
# пересобирается лишь при изменении зависимостей, а не при каждой правке исходников.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# `pnpm fetch` заполняет store только по lockfile, без файлов package.json
# приложений. Cache mount сохраняет store между сборками на этой машине, поэтому
# даже при изменённом lockfile скачиваются только новые пакеты.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: установка из store и компиляция
FROM deps AS build
COPY . .
# --offline: всё уже лежит в store, сеть не нужна.
# --filter @minicloud/api... = api плюс пакеты workspace, которые он использует.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/api..."
# Сборка в порядке зависимостей: сначала contracts, затем api.
RUN pnpm --filter "@minicloud/api..." build
# `pnpm deploy` копирует api только с production-зависимостями (без jest и
# Nest CLI) в /out, пакеты workspace попадают туда как настоящие папки.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @minicloud/api deploy --prod /out

# ---- dev: используется docker-compose.dev.yml (target: dev) для hot reload;
# во время работы исходники подключаются через bind mount поверх /repo/apps/api/src.
FROM build AS dev
ENV NODE_ENV=development
CMD ["pnpm", "--filter", "@minicloud/api", "dev"]

# ---- runtime: компактный production-образ
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
WORKDIR /app
# --chown: файлы принадлежат непривилегированному пользователю `node`, от которого
# запускается приложение.
COPY --from=build --chown=node:node /out ./
# Никогда не запускать от root: баг в приложении не должен давать root в контейнере.
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
