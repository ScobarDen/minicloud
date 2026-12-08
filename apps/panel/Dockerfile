# syntax=docker/dockerfile:1.7
# Image of apps/panel (Vue SPA). Build context is the repo root:
# `docker build -f apps/panel/Dockerfile .`
# Multi-stage: Node and pnpm are needed only to build static files; the final
# image is plain nginx with HTML/JS/CSS and no Node at all.

# One place to bump Node for the build stages.
ARG NODE_VERSION=22-alpine

# ---- base: Node + the exact pnpm version from package.json "packageManager"
FROM node:${NODE_VERSION} AS base
# Where pnpm keeps its content-addressable store; a cache mount targets it below.
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH=$PNPM_HOME:$PATH
# corepack ships with Node and installs the pinned pnpm.
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

# ---- deps: download every package listed in the lockfile
FROM base AS deps
# Only lockfile and workspace manifest, so this slow layer is reused until
# dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Fill the pnpm store from the lockfile; the cache mount survives between builds.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: install from the store and compile
FROM deps AS build
COPY . .
# Offline install of the panel and the workspace packages it depends on.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/panel..."
# Builds contracts and api-client first, then `vite build` of the panel into apps/panel/dist.
RUN pnpm --filter "@minicloud/panel..." build

# ---- dev: used by docker-compose.dev.yml (target: dev); Vite dev server with
# hot reload, sources bind-mounted over /repo/apps/panel/src.
FROM build AS dev
CMD ["pnpm", "--filter", "@minicloud/panel", "dev"]

# ---- runtime: static files behind nginx
# The unprivileged variant runs nginx as a non-root user and listens on 8080.
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
# SPA fallback + /api proxy with SSE-friendly settings.
COPY apps/panel/nginx.conf /etc/nginx/conf.d/default.conf
# Only the build output reaches the final image.
COPY --from=build /repo/apps/panel/dist /usr/share/nginx/html
EXPOSE 8080
