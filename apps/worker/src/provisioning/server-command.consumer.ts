// Reads worker.server-commands and settles every message by hand:
//  - ack            handler finished (or skipped a duplicate): remove the message;
//  - retry + ack    handler threw, attempts left: put a copy with attempt+1 into
//                   the delay queue, then ack the original;
//  - nack(requeue=false)  last attempt failed or the body is garbage: the
//                   broker moves it to the DLQ via the queue's dead-letter exchange.
// Why not plain nack(requeue=true) for retries: the message would come back
// instantly, in a tight loop, with no attempt counter.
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

  // OnApplicationBootstrap runs after every OnModuleInit, so the connection
  // and topology from RabbitService are ready before we start consuming.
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
      // A "poison" message will never parse, retrying is pointless.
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
        // Publish the copy first, ack second: if we crash in between, the
        // original is redelivered and the handler's idempotency absorbs the
        // duplicate. The other order could lose the command.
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
