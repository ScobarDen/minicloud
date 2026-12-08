// The error every client method throws for a non-2xx response. It carries the
// api's ApiError envelope, so UIs can show `message` or per-field `details`
// without parsing anything themselves.
import type { ApiError } from '@minicloud/contracts';

export class ApiClientError extends Error {
  constructor(readonly body: ApiError) {
    super(body.message);
    this.name = 'ApiClientError';
  }

  get status(): number {
    return this.body.statusCode;
  }
}
