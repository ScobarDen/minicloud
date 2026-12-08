# syntax=docker/dockerfile:1.7
# Image of apps/site, the Nuxt 3 SSR storefront. Build context is the repo
# root: `docker build -f apps/site/Dockerfile .`
# Multi-stage for the same reason as apps/api/Dockerfile: the toolchain stays
# in the build stages, the runtime image holds only the compiled server.

# One place to bump Node for every stage.
ARG NODE_VERSION=22-alpine

# ---- base: Node + the exact pnpm version from package.json "packageManager"
FROM node:${NODE_VERSION} AS base
# Where pnpm keeps its content-addressable store; a cache mount targets it below.
ENV PNPM_HOME=/pnpm \
    npm_config_store_dir=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# Puts the pnpm binary installed by corepack on PATH.
ENV PATH=$PNPM_HOME:$PATH
# corepack ships with Node and installs the pinned pnpm, no global npm install.
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
# All workspace files live under /repo inside the build stages.
WORKDIR /repo

# ---- deps: download every package listed in the lockfile
FROM base AS deps
# Only manifests: this slow layer is rebuilt only when dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Fill the pnpm store from the lockfile alone; the cache mount keeps it between builds.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# ---- build: install from the store and compile
FROM deps AS build
# Now the sources (filtered by the root .dockerignore).
COPY . .
# Offline install of the site and the workspace packages it depends on.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@minicloud/site..."
# Builds contracts and api-client first, then `nuxt build` into apps/site/.output.
RUN pnpm --filter "@minicloud/site..." build

# ---- dev: used by docker-compose.dev.yml (target: dev) for hot reload;
# sources are bind-mounted over the app folder at runtime.
FROM build AS dev
# Nuxt dev server must listen on all interfaces to be reachable from the host.
CMD ["pnpm", "--filter", "@minicloud/site", "dev", "--host", "0.0.0.0"]

# ---- runtime: the small production image
FROM node:${NODE_VERSION} AS runtime
# Production mode for Nitro; HOST/PORT tell the Nitro server where to listen.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
# The app lives in /app in the final image.
WORKDIR /app
# Only .output: Nitro bundles the server and copies the few runtime deps it
# needs into .output/server/node_modules, so no pnpm install and no
# workspace node_modules are needed here. Owned by the unprivileged user.
COPY --from=build --chown=node:node /repo/apps/site/.output ./.output
# Never run as root.
USER node
# Documents the port the Nitro server listens on (compose maps it to 3001).
EXPOSE 3000
# Start the self-contained Nitro server.
CMD ["node", ".output/server/index.mjs"]
