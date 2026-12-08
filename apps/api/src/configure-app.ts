// HTTP-level setup shared by main.ts and the e2e tests, so tests exercise the
// same prefix, versioning, validation and error format as production.
import { ValidationPipe, VersioningType, type INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { config } from './config';

export function configureApp(app: INestApplication): void {
  // /api + URI versioning => /api/v1/servers. A breaking change would add
  // controllers with version '2' next to v1, see docs/adr/0005.
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(
    new ValidationPipe({
      // Strip unknown fields and reject requests that send them: clients
      // learn about typos instead of having them silently ignored.
      whitelist: true,
      forbidNonWhitelisted: true,
      // Turn plain JSON/query strings into DTO class instances (with defaults
      // and @Type conversions applied).
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  // Browsers call the api directly only in local `pnpm dev` without proxies;
  // in Docker nginx/Nuxt proxy /api, so requests are same-origin anyway.
  app.enableCors({ origin: config.corsOrigins });

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('MiniCloud API')
      .setDescription('REST API of the MiniCloud educational platform')
      .setVersion('1')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('api/docs', app, document);
}
