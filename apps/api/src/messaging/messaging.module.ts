// Global module so ServersService, SupportService and HealthController can
// inject RabbitService without importing this module everywhere. There is
// exactly one connection per api process.
import { Global, Module } from '@nestjs/common';
import { RabbitService } from './rabbit.service';

@Global()
@Module({
  providers: [RabbitService],
  exports: [RabbitService],
})
export class MessagingModule {}
