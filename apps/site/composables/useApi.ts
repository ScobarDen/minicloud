// Возвращает общий типизированный api-client для страниц сайта. Nuxt импортирует
// его автоматически; используется в pages/index.vue (SSR) и pages/register.vue
// (браузер).
import { createApiClient } from '@minicloud/api-client';

export function useApi() {
  const config = useRuntimeConfig();
  // Во время SSR сервер Nuxt ходит в api напрямую по внутренней сети (быстро,
  // без лишнего хопа). Браузеру этот адрес недоступен, поэтому он использует
  // относительный URL: /api/v1/** попадает в server/api/v1/[...path].ts,
  // который проксирует запрос в api. Origin тот же, так что и CORS не нужен.
  return createApiClient({ baseUrl: import.meta.server ? config.apiInternalUrl : '' });
}
