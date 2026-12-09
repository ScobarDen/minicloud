# syntax=docker/dockerfile:1.7
# Образ apps/panel (Vue SPA). Контекст сборки — корень репозитория:
# `docker build -f apps/panel/Dockerfile .`
# Multi-stage: Node и pnpm нужны только для сборки статики; итоговый образ —
# обычный nginx с HTML/JS/CSS и вообще без Node.

# Единственное место, где меняется версия Node для стадий сборки.
ARG NODE_VERSION=22-alpine

# ---- base: Node + точная версия pnpm из поля "packageManager" в package.json
FROM node:${NODE_VERSION} AS base
# Здесь pnpm хранит content-addressable store; ниже на него нацелен cache mount.
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH=$PNPM_HOME:$PATH
# corepack входит в Node и ставит закреплённую версию pnpm.
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

# ---- deps: скачивание всех пакетов, перечисленных в lockfile
FROM base AS deps
# Только lockfile и манифест workspace, поэтому этот медленный слой
# переиспользуется, пока не изменятся зависимости.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Заполнение store pnpm по lockfile; cache mount сохраняется между сборками.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: установка из store и компиляция
FROM deps AS build
COPY . .
# Офлайн-установка panel и пакетов workspace, от которых она зависит.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/panel..."
# Сначала собираются contracts и api-client, затем `vite build` панели в apps/panel/dist.
RUN pnpm --filter "@minicloud/panel..." build

# ---- dev: используется docker-compose.dev.yml (target: dev); dev-сервер Vite с
# hot reload, исходники подключены через bind mount поверх /repo/apps/panel/src.
FROM build AS dev
CMD ["pnpm", "--filter", "@minicloud/panel", "dev"]

# ---- runtime: статика за nginx
# Вариант unprivileged запускает nginx от не-root пользователя и слушает 8080.
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
# SPA fallback + прокси /api с настройками, подходящими для SSE.
COPY apps/panel/nginx.conf /etc/nginx/conf.d/default.conf
# В итоговый образ попадает только результат сборки.
COPY --from=build /repo/apps/panel/dist /usr/share/nginx/html
EXPOSE 8080
