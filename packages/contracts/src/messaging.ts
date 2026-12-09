// Имена RabbitMQ и структуры сообщений, общие для apps/api (публикует команды,
// потребляет события статуса) и apps/worker (наоборот). Здесь живут только имена;
// каждое приложение объявляет свою часть топологии, полная картина — в
// docs/adr/0002-rabbitmq-topology.md.
import type { ServerStatus } from './server-status';

export const EXCHANGES = {
  /** direct: api -> worker, по одному routing key на команду. */
  commands: 'minicloud.commands',
  /** fanout: worker -> каждый экземпляр api. */
  events: 'minicloud.events',
  /** fanout: упавшие команды ждут здесь (TTL) и возвращаются в `commands`. */
  retry: 'minicloud.retry',
  /** fanout: команды, упавшие слишком много раз, попадают в DLQ. */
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

/** Тело каждого сообщения в exchange команд. */
export interface ServerCommandMessage {
  /** Уникален для каждой команды; позволяет worker логировать и дедуплицировать доставки. */
  messageId: string;
  type: ServerCommandType;
  serverId: string;
  /** "user:<id>" того, кто запросил команду. */
  requestedBy: string;
  occurredAt: string;
}

/** Тело каждого сообщения в exchange событий (routing key server.status). */
export interface ServerStatusEvent {
  serverId: string;
  ownerId: string;
  fromStatus: ServerStatus | null;
  toStatus: ServerStatus;
  ip: string | null;
  occurredAt: string;
}

/** Заголовок, которым worker считает попытки доставки в цикле повторов. */
export const ATTEMPT_HEADER = 'x-attempt';
export const MAX_ATTEMPTS = 3;
