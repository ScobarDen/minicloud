// Server и ServerEvent в том виде, в каком их возвращает api, плюс тела запросов
// для заказа сервера. DTO-классы api `implements` эти интерфейсы, поэтому
// расхождение между бэкендом и фронтендами превращается в ошибку компиляции.
import type { ServerStatus } from './server-status';

export interface Server {
  id: string;
  ownerId: string;
  planId: string;
  name: string;
  status: ServerStatus;
  ip: string | null;
  createdAt: string;
}

/** Одна строка истории статусов: кто перевёл сервер из какого статуса в какой. */
export interface ServerEvent {
  id: string;
  serverId: string;
  fromStatus: ServerStatus | null;
  toStatus: ServerStatus;
  /** "user:<id>" для людей, "worker" для фонового worker. */
  actor: string;
  createdAt: string;
}

export interface CreateServerRequest {
  name: string;
  planId: string;
}

/**
 * Заголовок, который клиент шлёт с POST /servers, чтобы повторный запрос не создал
 * второй заказ.
 */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
