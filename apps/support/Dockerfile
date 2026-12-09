# syntax=docker/dockerfile:1.7
# Образ apps/support — консоли поддержки на React. Контекст сборки — корень
# репозитория: `docker build -f apps/support/Dockerfile .`
# Multi-stage: Node + pnpm собирают статический бандл, а итоговый образ — только
# nginx с HTML/JS/CSS. Ни Node, ни node_modules, ни исходники в production не попадают.

# Единственное место, где меняется версия Node для всех стадий сборки.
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
# Только lockfile + манифест workspace: этот медленный слой пересобирается лишь
# при изменении зависимостей, а не при каждой правке исходников.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Заполнение store pnpm только по lockfile; cache mount сохраняет store между
# сборками, поэтому скачиваются только новые пакеты.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: установка из store и сборка бандла
FROM deps AS build
COPY . .
# --offline: всё уже лежит в store. Фильтр устанавливает консоль и пакеты
# workspace, которые она использует (api-client, contracts, ui-tokens).
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/support..."
# Сборка в порядке зависимостей: contracts, api-client, затем `vite build` -> apps/support/dist.
RUN pnpm --filter "@minicloud/support..." build

# ---- dev: используется docker-compose.dev.yml (target: dev); исходники
# подключаются через bind mount поверх /repo/apps/support/src, и Vite
# перезагружается при изменениях.
FROM build AS dev
ENV NODE_ENV=development
CMD ["pnpm", "--filter", "@minicloud/support", "dev"]

# ---- runtime: обычный nginx, раздающий статику
# Образ nginx "unprivileged" работает от не-root пользователя и поэтому
# слушает 8080 вместо 80 (портам ниже 1024 нужен root).
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
# Наш server-блок: SPA fallback и reverse proxy /api на сервис api.
COPY apps/support/nginx.conf /etc/nginx/conf.d/default.conf
# Только собранный бандл из стадии build, больше ничего.
COPY --from=build /repo/apps/support/dist /usr/share/nginx/html
EXPOSE 8080
