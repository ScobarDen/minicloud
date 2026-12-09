// Точка входа процесса api (`node dist/main.js`, запускается сервисом api в
// docker-compose.yml или через `pnpm dev`). Собирает Nest-приложение, применяет
// общую HTTP-настройку и слушает PORT.
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { config } from './config';
import { configureApp } from './configure-app';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  // Позволяет SIGTERM от Docker аккуратно закрыть соединения с БД и RabbitMQ
  // (хуки OnModuleDestroy), а не обрывать их посреди запроса.
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  Logger.log(`API on http://localhost:${config.port}/api, docs at /api/docs`, 'Bootstrap');
}

void bootstrap();
