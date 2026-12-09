// Фичемодуль поддержки: опирается на users и servers, а не дублирует их
// логику.
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServerEntity } from '../servers/entities/server.entity';
import { ServersModule } from '../servers/servers.module';
import { UsersModule } from '../users/users.module';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

@Module({
  imports: [TypeOrmModule.forFeature([ServerEntity]), UsersModule, ServersModule],
  controllers: [SupportController],
  providers: [SupportService],
})
export class SupportModule {}
