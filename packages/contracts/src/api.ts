// Сквозные структуры API: конверт ошибки, который любой эндпоинт возвращает при
// сбое, конверт пагинации, payload'ы аутентификации и отчёты поддержки. На них
// опираются клиенты, чтобы везде одинаково показывать ошибки и страницы.
import type { ServerStatus } from './server-status';
import type { User } from './user';

export const API_PREFIX = '/api/v1';

/** Единственная форма ошибки, которую возвращает api (её строит глобальный exception filter). */
export interface ApiError {
  statusCode: number;
  error: string;
  message: string;
  /** Сообщения валидации по полям, присутствуют в ответах 400. */
  details?: string[];
  path: string;
  timestamp: string;
}

/** Пагинация page/limit, см. docs/adr/0005-api-versioning-and-pagination.md. */
export interface PageQuery {
  page?: number;
  limit?: number;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

export interface Credentials {
  email: string;
  password: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface LoginResponse extends AuthTokens {
  user: User;
}

export interface RefreshRequest {
  refreshToken: string;
}

/** Что api кладёт внутрь access-токена. Guard'ы читают `role` отсюда. */
export interface JwtPayload {
  sub: string;
  email: string;
  role: User['role'];
  type: 'access' | 'refresh';
}

export interface StatusSummaryRow {
  planId: string;
  planName: string;
  status: ServerStatus;
  count: number;
}

export interface SupportServerQuery extends PageQuery {
  q?: string;
  status?: ServerStatus;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  db: boolean;
  rabbit: boolean;
}
