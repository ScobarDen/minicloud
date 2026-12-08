// Public entry of @minicloud/api-client. Contracts are re-exported so a
// frontend needs one import for both the client and the types it returns.
export * from '@minicloud/contracts';
export {
  createApiClient,
  newIdempotencyKey,
  type ApiClient,
  type ApiClientOptions,
} from './client';
export { ApiClientError } from './errors';
