// Entry point of the api process (`node dist/main.js`, started by the api
// service in docker-compose.yml or `pnpm dev`). Builds the Nest app, applies
// the shared HTTP setup and listens on PORT.
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { config } from './config';
import { configureApp } from './configure-app';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  // Lets Docker's SIGTERM close DB and RabbitMQ connections cleanly
  // (OnModuleDestroy hooks) instead of killing them mid-request.
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  Logger.log(`API on http://localhost:${config.port}/api, docs at /api/docs`, 'Bootstrap');
}

void bootstrap();
