// The one api client of the support console, built on @minicloud/api-client.
// Every page and hook imports `api` from here; tokens live in localStorage so
// a page reload keeps the session.
import { createApiClient, type AuthTokens } from '@minicloud/api-client';

const ACCESS_KEY = 'minicloud.support.access';
const REFRESH_KEY = 'minicloud.support.refresh';

export function saveTokens(tokens: AuthTokens): void {
  localStorage.setItem(ACCESS_KEY, tokens.accessToken);
  localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export function hasTokens(): boolean {
  return localStorage.getItem(ACCESS_KEY) !== null;
}

// A separate client without refreshAccessToken for the refresh call itself:
// otherwise a 401 from /auth/refresh would ask for another refresh and wait
// on its own pending promise forever.
const bareClient = createApiClient({ baseUrl: '' });

// Several queries can get 401 at the same moment when the access token
// expires. Sharing one in-flight promise means one refresh call, not five.
let refreshing: Promise<string | null> | null = null;

async function refresh(): Promise<string | null> {
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return null;
  try {
    const tokens = await bareClient.auth.refresh(refreshToken);
    saveTokens(tokens);
    return tokens.accessToken;
  } catch {
    clearTokens();
    return null;
  }
}

// baseUrl '' = same origin: the Vite dev proxy or nginx forwards /api to the api.
export const api = createApiClient({
  baseUrl: '',
  getAccessToken: () => localStorage.getItem(ACCESS_KEY),
  refreshAccessToken: () => {
    refreshing ??= refresh().finally(() => {
      refreshing = null;
    });
    return refreshing;
  },
});
