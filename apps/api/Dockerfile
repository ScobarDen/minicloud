# syntax=docker/dockerfile:1.7
# Image of apps/api. Also used by the one-shot `migrate` service in
# docker-compose.yml (same code, different command). Build context is the
# repo root: `docker build -f apps/api/Dockerfile .`
#
# Why multi-stage: the build needs the whole toolchain (TypeScript, Nest CLI,
# dev dependencies, sources of every workspace package), the runtime needs
# only compiled JS and production node_modules. Each stage starts from a
# clean image and copies just what it needs from the previous one, so the
# final image is several times smaller and contains no sources or compilers.

# One place to bump Node for every stage.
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
# Only the lockfile and workspace manifest: this layer (the slow download)
# is rebuilt only when dependencies change, not on every source edit.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# `pnpm fetch` fills the store from the lockfile alone, without package.json
# files of the apps. The cache mount keeps the store between builds on this
# machine, so even a changed lockfile downloads only the new packages.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: install from the store and compile
FROM deps AS build
COPY . .
# --offline: everything is already in the store, no network needed.
# --filter @minicloud/api... = the api plus the workspace packages it uses.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/api..."
# Builds in dependency order: contracts first, then the api.
RUN pnpm --filter "@minicloud/api..." build
# `pnpm deploy` copies the api with production dependencies only (no jest,
# no Nest CLI) into /out, workspace packages included as real folders.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @minicloud/api deploy --prod /out

# ---- dev: used by docker-compose.dev.yml (target: dev) for hot reload;
# sources are bind-mounted over /repo/apps/api/src at runtime.
FROM build AS dev
ENV NODE_ENV=development
CMD ["pnpm", "--filter", "@minicloud/api", "dev"]

# ---- runtime: the small production image
FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
WORKDIR /app
# --chown: files belong to the unprivileged `node` user that runs the app.
COPY --from=build --chown=node:node /out ./
# Never run as root: a bug in the app must not mean root in the container.
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
