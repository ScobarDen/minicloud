// Returns the shared typed api-client for pages of the site. Auto-imported by
// Nuxt, used in pages/index.vue (SSR) and pages/register.vue (browser).
import { createApiClient } from '@minicloud/api-client';

export function useApi() {
  const config = useRuntimeConfig();
  // During SSR the Nuxt server calls the api directly over the internal
  // network (fast, no extra hop). The browser cannot reach that address, so
  // it uses a relative URL: /api/v1/** hits server/api/v1/[...path].ts,
  // which proxies to the api. Same origin, so no CORS either.
  return createApiClient({ baseUrl: import.meta.server ? config.apiInternalUrl : '' });
}
