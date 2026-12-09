# syntax=docker/dockerfile:1.7
# Образ apps/worker. Та же multi-stage структура, что и в apps/api/Dockerfile
# (сначала прочитайте его — там объяснено назначение каждой стадии); отличаются
# только имя пакета и команда запуска. Контекст сборки — корень репозитория.

# Единственное место, где меняется версия Node для всех стадий.
ARG NODE_VERSION=22-alpine

# ---- base: Node + закреплённый pnpm через corepack, store pnpm в /pnpm/store
FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

# ---- deps: скачивание пакетов только по lockfile (кешируемый слой)
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Cache mount разделяет store pnpm со сборкой api: пакет, скачанный для одного
# образа, переиспользуется другим.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: офлайн-установка worker и его зависимостей из workspace, компиляция
FROM deps AS build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/worker..."
# Сначала contracts, затем worker (pnpm упорядочивает сборку по зависимостям).
RUN pnpm --filter "@minicloud/worker..." build
# Копия worker только с production-зависимостями и его node_modules в /out.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @minicloud/worker deploy --prod /out

# ---- dev: hot reload, исходники подключает через bind mount docker-compose.dev.yml
FROM build AS dev
ENV NODE_ENV=development
CMD ["pnpm", "--filter", "@minicloud/worker", "dev"]

# ---- runtime: скомпилированный JS + production-зависимости, больше ничего
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
# Непривилегированный пользователь; worker не нужны ни порт, ни права root.
USER node
CMD ["node", "dist/main.js"]
