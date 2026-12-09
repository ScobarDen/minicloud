// Типизированное представление переменных окружения, которые читает api. Все
// остальные файлы импортируют `config`, а не трогают process.env, поэтому
// полный список настроек виден в одном месте, а значения по умолчанию
// совпадают с .env.example.
// Используется в AppModule, data source TypeORM (migrations/seed) и guard'ах.

function int(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const env = process.env;

export const config = {
  port: int(env.PORT, 3000),
  db: {
    host: env.DB_HOST ?? 'localhost',
    port: int(env.DB_PORT, 3306),
    username: env.DB_USER ?? 'minicloud',
    password: env.DB_PASSWORD ?? 'minicloud',
    database: env.DB_NAME ?? 'minicloud',
  },
  rabbitUrl: env.RABBITMQ_URL ?? 'amqp://minicloud:minicloud@localhost:5672',
  jwt: {
    accessSecret: env.JWT_ACCESS_SECRET ?? 'change-me-access',
    refreshSecret: env.JWT_REFRESH_SECRET ?? 'change-me-refresh',
    accessTtlSeconds: int(env.JWT_ACCESS_TTL_SECONDS, 15 * 60),
    refreshTtlSeconds: int(env.JWT_REFRESH_TTL_SECONDS, 7 * 24 * 60 * 60),
  },
  corsOrigins: (
    env.CORS_ORIGINS ?? 'http://localhost:3001,http://localhost:8081,http://localhost:8082'
  )
    .split(',')
    .map((origin) => origin.trim()),
};
