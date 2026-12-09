// Типизированное представление переменных окружения воркера (см. .env.example).
// Параметры симуляции позволяют заставить provisioning падать чаще, чтобы
// наблюдать retry и dead-letter-очередь в RabbitMQ management UI.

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
  /** Сколько неподтверждённых сообщений RabbitMQ может одновременно выдать этому воркеру. */
  prefetch: num(env.WORKER_PREFETCH, 5),
  /** TTL retry-очереди. Чтобы его изменить, очередь нужно удалить (см. rabbit.service.ts). */
  retryDelayMs: num(env.RETRY_DELAY_MS, 5000),
  simulation: {
    failureRate: num(env.PROVISION_FAILURE_RATE, 0.3),
    minDelayMs: num(env.PROVISION_MIN_DELAY_MS, 2000),
    maxDelayMs: num(env.PROVISION_MAX_DELAY_MS, 5000),
  },
};
