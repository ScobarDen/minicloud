// Фичемодуль серверов. Экспортирует ServersService, потому что модуль
// поддержки переиспользует его логику переходов для кнопки "retry".
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PlansModule } from '../plans/plans.module';
import { ServerEventEntity } from './entities/server-event.entity';
import { ServerEntity } from './entities/server.entity';
import { ServersController } from './servers.controller';
import { ServersService } from './servers.service';

@Module({
  imports: [TypeOrmModule.forFeature([ServerEntity, ServerEventEntity]), PlansModule],
  controllers: [ServersController],
  providers: [ServersService],
  exports: [ServersService],
})
export class ServersModule {}
