// Nuxt config of apps/site, the public storefront (SSR). Read by `nuxt dev`
// and `nuxt build`. runtimeConfig values can be overridden at runtime by
// NUXT_* env vars (set in docker-compose.yml), so one image works everywhere.
export default defineNuxtConfig({
  compatibilityDate: '2024-11-01',
  devtools: { enabled: false },
  css: ['@minicloud/ui-tokens/tokens.css'],
  runtimeConfig: {
    // Server-only: never shipped to the browser. In Docker it is http://api:3000,
    // a hostname that exists only inside the compose network.
    apiInternalUrl: 'http://localhost:3000',
    public: {
      panelUrl: 'http://localhost:8081',
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      titleTemplate: '%s · MiniCloud',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
});
