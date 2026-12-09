// Корневой модуль воркера. Ни HTTP, ни контроллеров: только подключение к базе,
// подключение к RabbitMQ и consumer команд.
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { config } from './config';
import { ServerEventEntity } from './entities/server-event.entity';
import { ServerEntity } from './entities/server.entity';
import { ServerCommandConsumer } from './provisioning/server-command.consumer';
import { ServerCommandHandler } from './provisioning/server-command.handler';
import { Simulator } from './provisioning/simulator';
import { RabbitService } from './rabbit/rabbit.service';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'mysql',
      ...config.db,
      entities: [ServerEntity, ServerEventEntity],
      // Схемой владеет api. Воркер никогда не должен пытаться её менять.
      synchronize: false,
      timezone: 'Z',
      // Та же логика, что в apps/api/src/database/typeorm-options.ts: допустимо
      // в приватной sandbox-сети, в production используйте TLS.
      extra: { allowPublicKeyRetrieval: true },
    }),
    TypeOrmModule.forFeature([ServerEntity, ServerEventEntity]),
  ],
  providers: [RabbitService, Simulator, ServerCommandHandler, ServerCommandConsumer],
})
export class WorkerModule {}
