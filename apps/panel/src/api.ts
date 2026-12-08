// The one api-client instance of the panel. Pinia stores and views import
// `api` from here and never call fetch themselves. baseUrl '' = same origin:
// Vite's proxy (dev) or nginx (Docker) forwards /api to apps/api.
// The token callbacks read the auth store lazily, at request time, which also
// keeps the api.ts <-> stores/auth.ts import cycle harmless.
import { createApiClient } from '@minicloud/api-client';
import { useAuthStore } from './stores/auth';

export const api = createApiClient({
  baseUrl: '',
  getAccessToken: () => useAuthStore().accessToken,
  refreshAccessToken: () => useAuthStore().refresh(),
});

/**
 * No token and no refresh hook. Used for the refresh call itself: if that
 * call got 401 through `api`, the client would try to refresh again, forever.
 */
export const anonymousApi = createApiClient({ baseUrl: '' });
