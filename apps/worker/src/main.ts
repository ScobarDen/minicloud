// Точка входа процесса воркера. createApplicationContext() собирает DI-контейнер
// Nest без HTTP-сервера: есть модули, провайдеры и lifecycle-хуки, но никто не
// слушает порт.
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  // По SIGTERM (docker compose stop) закрываем AMQP-соединение. Неподтверждённые
  // сообщения возвращаются в очередь, и их подхватывает другой воркер.
  app.enableShutdownHooks();
  Logger.log('Worker started', 'Bootstrap');
}

void bootstrap();
