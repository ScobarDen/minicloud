// Глобальный модуль, чтобы ServersService, SupportService и HealthController
// могли внедрять RabbitService, не импортируя этот модуль повсюду. На процесс
// api приходится ровно одно подключение.
import { Global, Module } from '@nestjs/common';
import { RabbitService } from './rabbit.service';

@Global()
@Module({
  providers: [RabbitService],
  exports: [RabbitService],
})
export class MessagingModule {}
