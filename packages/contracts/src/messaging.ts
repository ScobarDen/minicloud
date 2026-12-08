// RabbitMQ names and message shapes shared by apps/api (publisher of commands,
// consumer of status events) and apps/worker (the opposite). Only names live
// here; each app declares the parts of the topology it owns, see
// docs/adr/0002-rabbitmq-topology.md for the full picture.
import type { ServerStatus } from './server-status';

export const EXCHANGES = {
  /** direct: api -> worker, one routing key per command. */
  commands: 'minicloud.commands',
  /** fanout: worker -> every api instance. */
  events: 'minicloud.events',
  /** fanout: failed commands wait here (TTL) and flow back to `commands`. */
  retry: 'minicloud.retry',
  /** fanout: commands that failed too many times end up in the DLQ. */
  deadLetter: 'minicloud.dlx',
} as const;

export const QUEUES = {
  serverCommands: 'worker.server-commands',
  serverCommandsRetry: 'worker.server-commands.retry',
  serverCommandsDead: 'worker.server-commands.dlq',
} as const;

export const ROUTING_KEYS = {
  provision: 'server.provision',
  start: 'server.start',
  stop: 'server.stop',
  delete: 'server.delete',
  status: 'server.status',
} as const;

export type ServerCommandType = 'provision' | 'start' | 'stop' | 'delete';

/** Body of every message on the commands exchange. */
export interface ServerCommandMessage {
  /** Unique per command; lets the worker log and dedupe deliveries. */
  messageId: string;
  type: ServerCommandType;
  serverId: string;
  /** "user:<id>" of whoever asked for it. */
  requestedBy: string;
  occurredAt: string;
}

/** Body of every message on the events exchange (routing key server.status). */
export interface ServerStatusEvent {
  serverId: string;
  ownerId: string;
  fromStatus: ServerStatus | null;
  toStatus: ServerStatus;
  ip: string | null;
  occurredAt: string;
}

/** Header the worker uses to count delivery attempts across the retry loop. */
export const ATTEMPT_HEADER = 'x-attempt';
export const MAX_ATTEMPTS = 3;
