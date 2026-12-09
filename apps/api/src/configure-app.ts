// Настройка уровня HTTP, общая для main.ts и e2e-тестов, чтобы тесты проверяли
// тот же префикс, версионирование, валидацию и формат ошибок, что и прод.
import { ValidationPipe, VersioningType, type INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { config } from './config';

export function configureApp(app: INestApplication): void {
  // /api + URI-версионирование => /api/v1/servers. Ломающее изменение добавило
  // бы контроллеры с версией '2' рядом с v1, см. docs/adr/0005.
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(
    new ValidationPipe({
      // Вырезать неизвестные поля и отклонять запросы, которые их шлют:
      // клиенты узнают об опечатках, а не получают их молчаливый игнор.
      whitelist: true,
      forbidNonWhitelisted: true,
      // Превращать обычный JSON и строки query в экземпляры DTO-классов
      // (с применёнными значениями по умолчанию и преобразованиями @Type).
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  // Браузеры ходят в api напрямую только при локальном `pnpm dev` без прокси;
  // в Docker /api проксируют nginx/Nuxt, так что запросы и так same-origin.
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
