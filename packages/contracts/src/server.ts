// Server and ServerEvent as the api returns them, plus the request bodies for
// ordering a server. The api's DTO classes `implements` these interfaces, so a
// drift between backend and frontends becomes a compile error.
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

/** One row of the status history: who moved the server from where to where. */
export interface ServerEvent {
  id: string;
  serverId: string;
  fromStatus: ServerStatus | null;
  toStatus: ServerStatus;
  /** "user:<id>" for people, "worker" for the background worker. */
  actor: string;
  createdAt: string;
}

export interface CreateServerRequest {
  name: string;
  planId: string;
}

/** Header the client sends with POST /servers so a retried request does not order twice. */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
