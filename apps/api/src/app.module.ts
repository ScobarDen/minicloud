// Корневой модуль api: подключает базу, RabbitMQ и все фичемодули и ставит
// два глобальных guard'а. Порядок провайдеров APP_GUARD — это порядок, в
// котором их запускает Nest: сначала "кто ты" (JWT), потом "можно ли тебе"
// (роли).
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './common/auth/jwt-auth.guard';
import { RolesGuard } from './common/auth/roles.guard';
import { typeormOptions } from './database/typeorm-options';
import { HealthController } from './health/health.controller';
import { MessagingModule } from './messaging/messaging.module';
import { PlansModule } from './plans/plans.module';
import { ServersModule } from './servers/servers.module';
import { SupportModule } from './support/support.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    TypeOrmModule.forRoot(typeormOptions),
    MessagingModule,
    AuthModule,
    UsersModule,
    PlansModule,
    ServersModule,
    SupportModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
