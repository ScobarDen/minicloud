# syntax=docker/dockerfile:1.7
# Image of apps/worker. Same multi-stage layout as apps/api/Dockerfile (read
# that one first for the reasoning behind every stage); only the package
# name and the start command differ. Build context is the repo root.

# One place to bump Node for every stage.
ARG NODE_VERSION=22-alpine

# ---- base: Node + pinned pnpm via corepack, pnpm store at /pnpm/store
FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

# ---- deps: download packages from the lockfile only (cached layer)
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# The cache mount shares the pnpm store with the api build: a package
# downloaded for one image is reused by the other.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: install the worker and its workspace deps offline, compile
FROM deps AS build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/worker..."
# contracts first, then the worker (pnpm sorts the build by dependencies).
RUN pnpm --filter "@minicloud/worker..." build
# Production-only copy of the worker with its node_modules into /out.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @minicloud/worker deploy --prod /out

# ---- dev: hot reload with sources bind-mounted by docker-compose.dev.yml
FROM build AS dev
ENV NODE_ENV=development
CMD ["pnpm", "--filter", "@minicloud/worker", "dev"]

# ---- runtime: compiled JS + production deps, nothing else
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
# Unprivileged user; the worker needs no port and no root rights.
USER node
CMD ["node", "dist/main.js"]
