// Typed view of the worker's environment variables (see .env.example).
// The simulation knobs let you make provisioning fail more often to watch
// retries and the dead-letter queue in the RabbitMQ management UI.

function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value === undefined || Number.isNaN(parsed) ? fallback : parsed;
}

const env = process.env;

export const config = {
  db: {
    host: env.DB_HOST ?? 'localhost',
    port: num(env.DB_PORT, 3306),
    username: env.DB_USER ?? 'minicloud',
    password: env.DB_PASSWORD ?? 'minicloud',
    database: env.DB_NAME ?? 'minicloud',
  },
  rabbitUrl: env.RABBITMQ_URL ?? 'amqp://minicloud:minicloud@localhost:5672',
  /** How many unacknowledged messages RabbitMQ may hand this worker at once. */
  prefetch: num(env.WORKER_PREFETCH, 5),
  /** TTL of the retry queue. Changing it requires deleting the queue (see rabbit.service.ts). */
  retryDelayMs: num(env.RETRY_DELAY_MS, 5000),
  simulation: {
    failureRate: num(env.PROVISION_FAILURE_RATE, 0.3),
    minDelayMs: num(env.PROVISION_MIN_DELAY_MS, 2000),
    maxDelayMs: num(env.PROVISION_MAX_DELAY_MS, 5000),
  },
};
