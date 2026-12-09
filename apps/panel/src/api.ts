// Единственный экземпляр api-client в панели. Pinia stores и views импортируют
// `api` отсюда и сами fetch не вызывают. baseUrl '' = тот же origin: прокси Vite
// (dev) или nginx (Docker) перенаправляет /api в apps/api.
// Колбэки токенов читают auth store лениво, в момент запроса, поэтому цикл
// импортов api.ts <-> stores/auth.ts безвреден.
import { createApiClient } from '@minicloud/api-client';
import { useAuthStore } from './stores/auth';

export const api = createApiClient({
  baseUrl: '',
  getAccessToken: () => useAuthStore().accessToken,
  refreshAccessToken: () => useAuthStore().refresh(),
});

/**
 * Без токена и без хука refresh. Используется для самого вызова refresh: если бы
 * этот вызов получил 401 через `api`, клиент снова пытался бы сделать refresh,
 * и так бесконечно.
 */
export const anonymousApi = createApiClient({ baseUrl: '' });
