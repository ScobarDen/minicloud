// Root module of the worker. No HTTP, no controllers: just a database
// connection, a RabbitMQ connection and the command consumer.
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
      // The api owns the schema. The worker must never try to change it.
      synchronize: false,
      timezone: 'Z',
      // Same reasoning as apps/api/src/database/typeorm-options.ts: OK in a
      // private sandbox network, use TLS in production.
      extra: { allowPublicKeyRetrieval: true },
    }),
    TypeOrmModule.forFeature([ServerEntity, ServerEventEntity]),
  ],
  providers: [RabbitService, Simulator, ServerCommandHandler, ServerCommandConsumer],
})
export class WorkerModule {}
