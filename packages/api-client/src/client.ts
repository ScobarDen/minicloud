// createApiClient() — единственный способ, которым три фронтенда общаются с apps/api.
// Pinia stores (panel), хуки TanStack Query (support) и Nuxt useAsyncData (site)
// вызывают эти методы, поэтому URL, заголовки и обработка ошибок написаны один раз.
// Типы берутся из @minicloud/contracts: если api меняет структуру, каждый фронтенд
// перестаёт компилироваться, а не ломается в runtime.
import {
  API_PREFIX,
  IDEMPOTENCY_KEY_HEADER,
  type ApiError,
  type CreateServerRequest,
  type Credentials,
  type LoginResponse,
  type AuthTokens,
  type Page,
  type PageQuery,
  type Plan,
  type Server,
  type ServerEvent,
  type StatusSummaryRow,
  type SupportServerQuery,
  type User,
} from '@minicloud/contracts';
import { ApiClientError } from './errors';

export interface ApiClientOptions {
  /** Origin api. '' означает "тот же origin": /api перенаправляет dev-прокси или nginx. */
  baseUrl?: string;
  /** Вызывается перед каждым запросом; для анонимных вызовов верните null. */
  getAccessToken?: () => string | null;
  /**
   * Вызывается один раз, когда запрос получает 401. Верните свежий access-токен,
   * чтобы повторить запрос, или null, чтобы сдаться (тогда UI отправит пользователя
   * на вход).
   */
  refreshAccessToken?: () => Promise<string | null>;
  fetch?: typeof fetch;
}

type Query = Record<string, string | number | undefined>;

interface RequestOptions {
  body?: unknown;
  query?: Query;
  headers?: Record<string, string>;
}

function toQueryString(query: Query | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = options.baseUrl ?? '';
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));

  async function send(method: string, path: string, opts: RequestOptions, token: string | null) {
    const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    return doFetch(`${baseUrl}${API_PREFIX}${path}${toQueryString(opts.query)}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  }

  async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    let response = await send(method, path, opts, options.getAccessToken?.() ?? null);

    // Access-токены намеренно живут недолго. Вместо того чтобы заставлять каждый экран
    // обрабатывать истечение, клиент один раз обновляет токен и повторяет тот же запрос.
    if (response.status === 401 && options.refreshAccessToken) {
      const fresh = await options.refreshAccessToken();
      if (fresh) response = await send(method, path, opts, fresh);
    }

    if (response.status === 204) return undefined as T;
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new ApiClientError(
        (payload as ApiError | null) ?? {
          statusCode: response.status,
          error: response.statusText,
          message: `Request failed with status ${response.status}`,
          path,
          timestamp: new Date().toISOString(),
        },
      );
    }
    return payload as T;
  }

  return {
    auth: {
      register: (body: Credentials) => request<User>('POST', '/auth/register', { body }),
      login: (body: Credentials) => request<LoginResponse>('POST', '/auth/login', { body }),
      refresh: (refreshToken: string) =>
        request<AuthTokens>('POST', '/auth/refresh', { body: { refreshToken } }),
      me: () => request<User>('GET', '/users/me'),
    },
    plans: {
      list: () => request<Plan[]>('GET', '/plans'),
    },
    servers: {
      list: (query: PageQuery = {}) =>
        request<Page<Server>>('GET', '/servers', { query: { ...query } }),
      get: (id: string) => request<Server>('GET', `/servers/${id}`),
      events: (id: string) => request<ServerEvent[]>('GET', `/servers/${id}/events`),
      create: (body: CreateServerRequest, idempotencyKey: string = newIdempotencyKey()) =>
        request<Server>('POST', '/servers', {
          body,
          headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
        }),
      start: (id: string) => request<Server>('POST', `/servers/${id}/start`),
      stop: (id: string) => request<Server>('POST', `/servers/${id}/stop`),
      remove: (id: string) => request<Server>('DELETE', `/servers/${id}`),
      /**
       * URL для EventSource. Браузерный EventSource не умеет задавать заголовки,
       * поэтому токен передаётся в query string; guard api принимает его там
       * только для этого одного маршрута.
       */
      streamUrl: (accessToken: string) =>
        `${baseUrl}${API_PREFIX}/servers/stream${toQueryString({ access_token: accessToken })}`,
    },
    support: {
      users: (query: { q?: string } & PageQuery = {}) =>
        request<Page<User>>('GET', '/support/users', { query: { ...query } }),
      servers: (query: SupportServerQuery = {}) =>
        request<Page<Server>>('GET', '/support/servers', { query: { ...query } }),
      retry: (id: string) => request<Server>('POST', `/support/servers/${id}/retry`),
      statusSummary: () => request<StatusSummaryRow[]>('GET', '/support/reports/status-summary'),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
