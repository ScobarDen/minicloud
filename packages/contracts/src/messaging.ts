// Имена RabbitMQ и структуры сообщений, общие для apps/api (публикует команды,
// потребляет события статуса) и apps/worker (наоборот). Каждое приложение объявляет
// свою часть топологии, полная картина — в docs/adr/0002-rabbitmq-topology.md.
// Очередь команд объявляют оба: см. SERVER_COMMANDS_QUEUE ниже.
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

/** Routing key каждой команды: им api публикует, по ним очередь команд привязана к exchange. */
export const COMMAND_ROUTING_KEYS = [
  ROUTING_KEYS.provision,
  ROUTING_KEYS.start,
  ROUTING_KEYS.stop,
  ROUTING_KEYS.delete,
] as const;

/**
 * Очередь команд и её аргументы. Её объявляют и api, и worker: иначе команда,
 * опубликованная до первого старта worker, ушла бы в exchange без очереди и
 * пропала. Аргументы должны совпадать до байта, поэтому они живут здесь: при
 * расхождении брокер отвечает PRECONDITION_FAILED.
 */
export const SERVER_COMMANDS_QUEUE = {
  name: QUEUES.serverCommands,
  options: { durable: true, deadLetterExchange: EXCHANGES.deadLetter },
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
