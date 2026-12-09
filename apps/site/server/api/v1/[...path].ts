// Единственный серверный маршрут Nitro на сайте: пересылает /api/v1/** из
// браузера в apps/api. Вызывается из pages/register.vue через api-client.
// Это намеренно чистый прокси: все бизнес-правила живут в api, чтобы витрина
// никогда не стала вторым бэкендом, который может с ним разойтись.
export default defineEventHandler((event) => {
  const { apiInternalUrl } = useRuntimeConfig(event);
  const path = getRouterParam(event, 'path') ?? '';
  const query = getRequestURL(event).search;
  return proxyRequest(event, `${apiInternalUrl}/api/v1/${path}${query}`);
});
