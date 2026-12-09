// Читает worker.server-commands и вручную завершает каждое сообщение:
//  - ack            handler отработал (или пропустил дубликат): удалить сообщение;
//  - retry + ack    handler бросил исключение, попытки остались: положить копию с
//                   attempt+1 в очередь задержки, затем сделать ack оригинала;
//  - nack(requeue=false)  последняя попытка не удалась или тело — мусор: брокер
//                   переносит сообщение в DLQ через dead-letter exchange очереди.
// Почему для retry не обычный nack(requeue=true): сообщение вернулось бы
// мгновенно, в плотном цикле и без счётчика попыток.
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import {
  ATTEMPT_HEADER,
  EXCHANGES,
  MAX_ATTEMPTS,
  QUEUES,
  type ServerCommandMessage,
} from '@minicloud/contracts';
import type { ConsumeMessage } from 'amqplib';
import { RabbitService } from '../rabbit/rabbit.service';
import { ServerCommandHandler } from './server-command.handler';

@Injectable()
export class ServerCommandConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(ServerCommandConsumer.name);

  constructor(
    private readonly rabbit: RabbitService,
    private readonly handler: ServerCommandHandler,
  ) {}

  // OnApplicationBootstrap выполняется после всех OnModuleInit, поэтому
  // соединение и топология из RabbitService готовы до начала чтения очереди.
  async onApplicationBootstrap(): Promise<void> {
    await this.rabbit.channel.consume(QUEUES.serverCommands, (msg) => {
      if (msg) void this.onMessage(msg);
    });
    this.logger.log(`Consuming ${QUEUES.serverCommands}`);
  }

  async onMessage(msg: ConsumeMessage): Promise<void> {
    const channel = this.rabbit.channel;

    let command: ServerCommandMessage;
    try {
      command = JSON.parse(msg.content.toString()) as ServerCommandMessage;
    } catch {
      // "Ядовитое" сообщение не распарсится никогда, retry бессмыслен.
      this.logger.error('Malformed command, sending to DLQ');
      channel.nack(msg, false, false);
      return;
    }

    const attempt = Number(msg.properties.headers?.[ATTEMPT_HEADER] ?? 1);
    try {
      await this.handler.handle(command);
      channel.ack(msg);
    } catch (error) {
      this.logger.warn(
        `${command.type} ${command.serverId} failed (attempt ${attempt}/${MAX_ATTEMPTS}): ${String(error)}`,
      );
      if (attempt < MAX_ATTEMPTS) {
        // Сначала публикуем копию, потом ack: если упадём между ними, оригинал
        // будет доставлен повторно, а идемпотентность handler'а поглотит
        // дубликат. При обратном порядке команда может потеряться.
        channel.publish(EXCHANGES.retry, msg.fields.routingKey, msg.content, {
          ...msg.properties,
          persistent: true,
          headers: { ...msg.properties.headers, [ATTEMPT_HEADER]: attempt + 1 },
        });
        channel.ack(msg);
      } else {
        await this.handler.giveUp(command).catch((e: unknown) => this.logger.error(e));
        channel.nack(msg, false, false);
      }
    }
  }
}
