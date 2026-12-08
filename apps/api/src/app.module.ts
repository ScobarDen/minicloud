// Root module of the api: wires the database connection, RabbitMQ and every
// feature module, and installs the two global guards. Order of APP_GUARD
// providers is the order Nest runs them: first "who are you" (JWT), then
// "are you allowed" (roles).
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
