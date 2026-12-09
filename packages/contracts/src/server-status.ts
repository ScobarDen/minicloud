// Конечный автомат жизненного цикла сервера: единственное место, где сказано,
// какой статус может следовать за каким. api сверяется с ним перед тем, как
// принять команду пользователя (иначе отвечает 409), worker — перед каждым шагом,
// panel — чтобы решить, какие кнопки показывать. Измените переход здесь, и все
// трое последуют за ним.

export const SERVER_STATUSES = [
  'pending',
  'provisioning',
  'running',
  'failed',
  'starting',
  'stopping',
  'stopped',
  'deleting',
  'deleted',
] as const;

export type ServerStatus = (typeof SERVER_STATUSES)[number];

// Список смежности вместо большого switch: легко читается сверху вниз и легко
// покрывается исчерпывающими тестами. 'failed' -> 'pending' — это кнопка "retry"
// в консоли поддержки.
export const SERVER_TRANSITIONS: Readonly<Record<ServerStatus, readonly ServerStatus[]>> = {
  pending: ['provisioning', 'deleting'],
  provisioning: ['running', 'failed', 'deleting'],
  running: ['stopping', 'deleting'],
  failed: ['pending', 'deleting'],
  starting: ['running', 'deleting'],
  stopping: ['stopped', 'deleting'],
  stopped: ['starting', 'deleting'],
  deleting: ['deleted'],
  deleted: [],
};

export function canTransition(from: ServerStatus, to: ServerStatus): boolean {
  return SERVER_TRANSITIONS[from].includes(to);
}

export class InvalidStatusTransitionError extends Error {
  constructor(
    readonly from: ServerStatus,
    readonly to: ServerStatus,
  ) {
    super(`Cannot move server from "${from}" to "${to}"`);
    this.name = 'InvalidStatusTransitionError';
  }
}

export function assertTransition(from: ServerStatus, to: ServerStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidStatusTransitionError(from, to);
  }
}

/** Статусы, в которых ничего не происходит и пользователь может отправить команду. */
export const SETTLED_STATUSES: readonly ServerStatus[] = [
  'running',
  'stopped',
  'failed',
  'deleted',
];
