# syntax=docker/dockerfile:1.7
# Image of apps/support, the React support console. Build context is the repo
# root: `docker build -f apps/support/Dockerfile .`
# Multi-stage: Node + pnpm build the static bundle, and the final image is only
# nginx with HTML/JS/CSS. No Node, no node_modules, no sources ship to production.

# One place to bump Node for every build stage.
ARG NODE_VERSION=22-alpine

# ---- base: Node + the exact pnpm version from package.json "packageManager"
FROM node:${NODE_VERSION} AS base
# Where pnpm keeps its content-addressable store; a cache mount targets it below.
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH=$PNPM_HOME:$PATH
# corepack ships with Node and installs the pinned pnpm, no global npm install.
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

# ---- deps: download every package listed in the lockfile
FROM base AS deps
# Only lockfile + workspace manifest: this slow layer is rebuilt only when
# dependencies change, not on every source edit.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Fill the pnpm store from the lockfile alone; the cache mount keeps the store
# between builds, so only new packages are downloaded.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: install from the store and bundle
FROM deps AS build
COPY . .
# --offline: everything is already in the store. The filter installs the
# console plus the workspace packages it uses (api-client, contracts, ui-tokens).
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/support..."
# Builds in dependency order: contracts, api-client, then `vite build` -> apps/support/dist.
RUN pnpm --filter "@minicloud/support..." build

# ---- dev: used by docker-compose.dev.yml (target: dev); sources are
# bind-mounted over /repo/apps/support/src and Vite reloads on change.
FROM build AS dev
ENV NODE_ENV=development
CMD ["pnpm", "--filter", "@minicloud/support", "dev"]

# ---- runtime: plain nginx serving the static files
# The "unprivileged" nginx image runs as a non-root user and therefore
# listens on 8080 instead of 80 (ports below 1024 need root).
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
# Our server block: SPA fallback and the /api reverse proxy to the api service.
COPY apps/support/nginx.conf /etc/nginx/conf.d/default.conf
# Only the built bundle from the build stage, nothing else.
COPY --from=build /repo/apps/support/dist /usr/share/nginx/html
EXPOSE 8080
