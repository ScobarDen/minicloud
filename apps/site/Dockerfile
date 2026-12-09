# syntax=docker/dockerfile:1.7
# Образ apps/site — SSR-витрины на Nuxt 3. Контекст сборки — корень
# репозитория: `docker build -f apps/site/Dockerfile .`
# Multi-stage по той же причине, что и в apps/api/Dockerfile: toolchain остаётся
# в стадиях сборки, а runtime-образ содержит только скомпилированный сервер.

# Единственное место, где меняется версия Node для всех стадий.
ARG NODE_VERSION=22-alpine

# ---- base: Node + точная версия pnpm из поля "packageManager" в package.json
FROM node:${NODE_VERSION} AS base
# Здесь pnpm хранит content-addressable store; ниже на него нацелен cache mount.
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# Добавляет в PATH бинарник pnpm, установленный corepack.
ENV PATH=$PNPM_HOME:$PATH
# corepack входит в Node и ставит закреплённую версию pnpm без глобального npm install.
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
# В стадиях сборки все файлы workspace лежат в /repo.
WORKDIR /repo

# ---- deps: скачивание всех пакетов, перечисленных в lockfile
FROM base AS deps
# Только манифесты: этот медленный слой пересобирается лишь при изменении зависимостей.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Заполнение store pnpm только по lockfile; cache mount сохраняет его между сборками.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: установка из store и компиляция
FROM deps AS build
# Теперь исходники (отфильтрованные корневым .dockerignore).
COPY . .
# Офлайн-установка site и пакетов workspace, от которых он зависит.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/site..."
# Сначала собираются contracts и api-client, затем `nuxt build` в apps/site/.output.
RUN pnpm --filter "@minicloud/site..." build

# ---- dev: используется docker-compose.dev.yml (target: dev) для hot reload;
# во время работы исходники подключаются через bind mount поверх папки приложения.
FROM build AS dev
# Dev-сервер Nuxt должен слушать все интерфейсы, чтобы быть доступным с хоста.
CMD ["pnpm", "--filter", "@minicloud/site", "dev", "--host", "0.0.0.0"]

# ---- runtime: компактный production-образ
FROM node:${NODE_VERSION} AS runtime
# Production-режим для Nitro; HOST/PORT задают, где слушает сервер Nitro.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
# В итоговом образе приложение лежит в /app.
WORKDIR /app
# Только .output: Nitro собирает сервер в бандл и копирует немногие нужные ему
# runtime-зависимости в .output/server/node_modules, поэтому здесь не нужны ни
# pnpm install, ни node_modules workspace. Владелец — непривилегированный пользователь.
COPY --from=build --chown=node:node /repo/apps/site/.output ./.output
# Никогда не запускать от root.
USER node
# Документирует порт, который слушает сервер Nitro (compose пробрасывает его на 3001).
EXPOSE 3000
# Запуск самодостаточного сервера Nitro.
CMD ["node", ".output/server/index.mjs"]
