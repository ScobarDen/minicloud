// Ошибка, которую любой метод клиента бросает на ответ не из диапазона 2xx. Она несёт
// конверт ApiError от api, поэтому UI может показать `message` или `details` по полям,
// ничего не разбирая самостоятельно.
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
