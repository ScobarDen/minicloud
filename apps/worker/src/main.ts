// Entry point of the worker process. createApplicationContext() builds the
// Nest DI container without an HTTP server: we get modules, providers and
// lifecycle hooks, and nothing listens on a port.
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  // On SIGTERM (docker compose stop) close the AMQP connection. Unacked
  // messages go back to the queue and another worker picks them up.
  app.enableShutdownHooks();
  Logger.log('Worker started', 'Bootstrap');
}

void bootstrap();
