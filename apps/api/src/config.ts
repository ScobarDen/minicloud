// Typed view of the environment variables the api reads. Every other file
// imports `config` instead of touching process.env, so the full list of
// settings is visible in one place and defaults match .env.example.
// Used by AppModule, the TypeORM data source (migrations/seed) and guards.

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
