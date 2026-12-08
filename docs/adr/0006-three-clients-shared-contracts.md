# ADR-0006: Three clients on three frameworks, sharing contracts and an API client

- Status: accepted
- Date: 2026-12-08

## Context

MiniCloud has three audiences with different needs:

| Client         | Audience                           | Main need                           | Framework                     |
| -------------- | ---------------------------------- | ----------------------------------- | ----------------------------- |
| `apps/site`    | anonymous visitors, search engines | SEO, fast first paint               | Nuxt 3 (SSR)                  |
| `apps/panel`   | customers                          | interactive app, live updates, i18n | Vue 3 SPA + Pinia             |
| `apps/support` | staff                              | data-heavy search and tables, forms | React 18 SPA + TanStack Query |

In a real company the split would follow the needs (SSR for the storefront,
SPA for logged-in tools) and the teams. Here the frameworks are also chosen
to show the same task solved three ways: compare how each loads a list
(comments in `apps/panel/src/stores/servers.ts`,
`apps/site/pages/index.vue`, `apps/support/src/pages/ServersPage.tsx`).

## Decision

- Each client is a separate app with its own build and image: separate
  deploys, separate failure domains, no lowest-common-denominator framework.
- Nothing about the API is duplicated: `packages/contracts` holds the types,
  `packages/api-client` the HTTP calls (URLs, headers, Idempotency-Key, token
  refresh, error envelope). A breaking API change breaks the clients' build,
  not production.
- Look and feel are shared through CSS variables only (`packages/ui-tokens`),
  no shared component library: components cannot be shared across Vue and
  React anyway, tokens can.
- SPAs are served by nginx that also proxies `/api` to the api: same origin,
  no CORS, no api URL baked into the bundle. The Nuxt site proxies through a
  Nitro server route and calls the api over the internal network during SSR.

## Consequences

- Three toolchains to keep up to date.
- The shared packages are built (tsup, ESM + CJS) before apps; root scripts
  `typecheck`/`test`/`dev` do it first.
- Adding a fourth client costs only the UI; the data layer already exists.
