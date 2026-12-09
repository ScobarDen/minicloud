// Единственный api-клиент консоли поддержки, построенный на @minicloud/api-client.
// Все страницы и хуки импортируют `api` отсюда; токены хранятся в localStorage,
// поэтому перезагрузка страницы сохраняет сессию.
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

// Отдельный клиент без refreshAccessToken для самого вызова refresh: иначе 401
// от /auth/refresh запросил бы ещё один refresh и вечно ждал бы собственный
// незавершённый promise.
const bareClient = createApiClient({ baseUrl: '' });

// Когда access token истекает, несколько queries могут получить 401 одновременно.
// Общий promise для выполняющегося запроса даёт один вызов refresh, а не пять.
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

// baseUrl '' = тот же origin: dev-прокси Vite или nginx перенаправляет /api в api.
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
