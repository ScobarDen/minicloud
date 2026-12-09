// Превращает всё, что перехватил view, в одну читаемую строку. ApiClientError
// содержит конверт ошибки api; для 400 список `details` указывает, какое поле
// не прошло проверку.
import { ApiClientError } from '@minicloud/api-client';

export function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.body.details?.length ? error.body.details.join('; ') : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
