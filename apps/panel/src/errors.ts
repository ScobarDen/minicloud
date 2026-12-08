// Turns anything a view catches into one readable line. ApiClientError carries
// the api's error envelope; for 400 its `details` list says which field failed.
import { ApiClientError } from '@minicloud/api-client';

export function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.body.details?.length ? error.body.details.join('; ') : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
