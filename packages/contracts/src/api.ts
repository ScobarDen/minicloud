// Cross-cutting API shapes: the error envelope every endpoint returns on
// failure, the pagination envelope, auth payloads and support reports.
// Clients rely on these to show errors and pages the same way everywhere.
import type { ServerStatus } from './server-status';
import type { User } from './user';

export const API_PREFIX = '/api/v1';

/** The only error shape the api ever returns (built by the global exception filter). */
export interface ApiError {
  statusCode: number;
  error: string;
  message: string;
  /** Field-level validation messages, present for 400 responses. */
  details?: string[];
  path: string;
  timestamp: string;
}

/** page/limit pagination, see docs/adr/0005-api-versioning-and-pagination.md. */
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

/** What the api puts inside the access token. Guards read `role` from here. */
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
