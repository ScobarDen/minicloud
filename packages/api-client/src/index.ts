// Публичная точка входа @minicloud/api-client. Контракты реэкспортируются, чтобы
// фронтенду хватало одного импорта и для клиента, и для возвращаемых им типов.
export * from '@minicloud/contracts';
export {
  createApiClient,
  newIdempotencyKey,
  type ApiClient,
  type ApiClientOptions,
} from './client';
export { ApiClientError } from './errors';
