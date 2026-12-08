// Support feature module: builds on users and servers instead of duplicating
// their logic.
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
