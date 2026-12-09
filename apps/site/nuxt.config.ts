// Конфиг Nuxt для apps/site, публичной витрины (SSR). Его читают `nuxt dev` и
// `nuxt build`. Значения runtimeConfig можно переопределить в рантайме через
// env-переменные NUXT_* (задаются в docker-compose.yml), так что один образ
// работает везде.
export default defineNuxtConfig({
  compatibilityDate: '2024-11-01',
  devtools: { enabled: false },
  css: ['@minicloud/ui-tokens/tokens.css'],
  runtimeConfig: {
    // Только для сервера: в браузер не попадает. В Docker это http://api:3000 —
    // имя хоста, которое существует только внутри сети compose.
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
