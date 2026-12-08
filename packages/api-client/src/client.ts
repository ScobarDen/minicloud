// createApiClient() is the only way the three frontends talk to apps/api.
// Pinia stores (panel), TanStack Query hooks (support) and Nuxt useAsyncData
// (site) all call these methods, so URLs, headers and error handling are
// written once. Types come from @minicloud/contracts: if the api changes a
// shape, every frontend stops compiling instead of breaking at runtime.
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
  /** Origin of the api. '' means "same origin": the dev proxy or nginx forwards /api. */
  baseUrl?: string;
  /** Called before every request; return null for anonymous calls. */
  getAccessToken?: () => string | null;
  /**
   * Called once when a request gets 401. Return a fresh access token to retry
   * the request, or null to give up (the UI then sends the user to login).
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

    // Access tokens are short-lived on purpose. Instead of making every screen
    // handle expiry, the client refreshes once and replays the same request.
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
       * URL for EventSource. The browser's EventSource cannot set headers, so
       * the token goes into the query string; the api's guard accepts it there
       * only for this one route.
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
