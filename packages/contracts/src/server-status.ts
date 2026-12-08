// The server lifecycle state machine: the single place that says which status
// may follow which. The api checks it before accepting a user command (and
// answers 409 otherwise), the worker checks it before every step, the panel
// uses it to decide which buttons to show. Change a transition here and all
// three follow.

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

// Adjacency list instead of a big switch: easy to read top to bottom and easy
// to test exhaustively. 'failed' -> 'pending' is the support "retry" button.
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

/** Statuses in which nothing is happening and the user may issue a command. */
export const SETTLED_STATUSES: readonly ServerStatus[] = [
  'running',
  'stopped',
  'failed',
  'deleted',
];
