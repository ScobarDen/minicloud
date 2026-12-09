// Единственная дверь api в RabbitMQ. Две задачи:
//  1. publishCommand(): ServersService вызывает его после коммита изменения,
//     и worker забирает команду из exchange `minicloud.commands`.
//  2. statusEvents$: сюда попадает каждое событие `server.status` (от worker
//     или от самого api); SSE-эндпоинт подписывается и стримит его в браузеры.
// Путь обновления статуса: worker -> minicloud.events (fanout) -> приватная
// очередь этого инстанса -> statusEvents$ -> ServersController.stream() -> EventSource.
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  EXCHANGES,
  ROUTING_KEYS,
  type ServerCommandMessage,
  type ServerCommandType,
  type ServerStatusEvent,
} from '@minicloud/contracts';
import * as amqp from 'amqplib';
import { randomUUID } from 'node:crypto';
import { Subject } from 'rxjs';
import { config } from '../config';

type AmqpConnection = Awaited<ReturnType<typeof amqp.connect>>;

const CONNECT_ATTEMPTS = 10;
const CONNECT_DELAY_MS = 2000;

@Injectable()
export class RabbitService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitService.name);
  private connection?: AmqpConnection;
  private channel?: amqp.Channel;

  readonly statusEvents$ = new Subject<ServerStatusEvent>();

  async onModuleInit(): Promise<void> {
    this.connection = await this.connectWithRetry();
    this.channel = await this.connection.createChannel();

    // assertExchange идемпотентен: создаёт exchange или проверяет, что у
    // существующего те же настройки. Worker объявляет те же два, поэтому
    // неважно, какой сервис стартует первым.
    await this.channel.assertExchange(EXCHANGES.commands, 'direct', { durable: true });
    await this.channel.assertExchange(EXCHANGES.events, 'fanout', { durable: true });

    // Своя приватная очередь на каждый инстанс api: с именем '' брокер
    // генерирует его сам, exclusive + autoDelete удаляет очередь, когда этот
    // процесс отключается. С fanout exchange каждый инстанс api получает каждое
    // событие и может обслуживать своих SSE-клиентов. Общая именованная
    // очередь, наоборот, делила бы события между инстансами (competing
    // consumers).
    const { queue } = await this.channel.assertQueue('', { exclusive: true, autoDelete: true });
    await this.channel.bindQueue(queue, EXCHANGES.events, ROUTING_KEYS.status);
    await this.channel.consume(
      queue,
      (msg) => {
        if (!msg) return;
        try {
          this.statusEvents$.next(JSON.parse(msg.content.toString()) as ServerStatusEvent);
        } catch (error) {
          this.logger.warn(`Dropping malformed status event: ${String(error)}`);
        }
      },
      // noAck: потерянное уведомление в UI безвредно, следующая загрузка
      // страницы прочитает настоящий статус из MySQL. Команды же worker
      // подтверждает (ack) вручную, потому что их потеря означала бы потерю
      // реальной работы.
      { noAck: true },
    );
    this.logger.log('Connected to RabbitMQ');
  }

  async onModuleDestroy(): Promise<void> {
    this.statusEvents$.complete();
    await this.connection?.close().catch(() => undefined);
  }

  isConnected(): boolean {
    return Boolean(this.channel);
  }

  publishCommand(type: ServerCommandType, serverId: string, requestedBy: string): void {
    const message: ServerCommandMessage = {
      messageId: randomUUID(),
      type,
      serverId,
      requestedBy,
      occurredAt: new Date().toISOString(),
    };
    // persistent: сообщение пишется на диск и переживает рестарт брокера
    // (очередь тоже durable, её объявляет worker).
    this.requireChannel().publish(EXCHANGES.commands, ROUTING_KEYS[type], this.encode(message), {
      persistent: true,
      messageId: message.messageId,
      contentType: 'application/json',
    });
  }

  publishStatus(event: ServerStatusEvent): void {
    this.requireChannel().publish(EXCHANGES.events, ROUTING_KEYS.status, this.encode(event), {
      contentType: 'application/json',
    });
  }

  private encode(payload: unknown): Buffer {
    return Buffer.from(JSON.stringify(payload));
  }

  private requireChannel(): amqp.Channel {
    if (!this.channel) throw new Error('RabbitMQ channel is not ready');
    return this.channel;
  }

  // compose запускает api только после того, как RabbitMQ стал healthy, но
  // локальный `pnpm dev` может обогнать брокер, поэтому несколько повторов
  // делают старт снисходительным к этому.
  private async connectWithRetry(): Promise<AmqpConnection> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await amqp.connect(config.rabbitUrl);
      } catch (error) {
        if (attempt >= CONNECT_ATTEMPTS) throw error;
        this.logger.warn(`RabbitMQ not ready (attempt ${attempt}), retrying...`);
        await new Promise((resolve) => setTimeout(resolve, CONNECT_DELAY_MS));
      }
    }
  }
}
