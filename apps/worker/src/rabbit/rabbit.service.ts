// Подключение воркера к RabbitMQ и вся топология команд. Почему голый amqplib,
// а не @nestjs/microservices, см. в docs/adr/0002. Коротко: нужно видеть и
// контролировать exchange'и, аргументы DLX, ручные ack/nack и retry-очередь,
// а транспорт Nest всё это прячет.
//
// Топология, которая здесь объявляется:
//
//   api --server.provision|start|stop|delete--> [minicloud.commands] (direct)
//        --> очередь worker.server-commands  (x-dead-letter-exchange = minicloud.dlx)
//              | handler упал, attempt < 3: переопубликовать в [minicloud.retry] + ack
//              |    --> очередь worker.server-commands.retry (TTL 5s, DLX = minicloud.commands)
//              |    --> по истечении TTL брокер возвращает её в основную очередь
//              | handler упал, attempt = 3: nack(requeue = false)
//                   --> [minicloud.dlx] (fanout) --> очередь worker.server-commands.dlq
//
//   worker --server.status--> [minicloud.events] (fanout) --> каждый инстанс api
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EXCHANGES, QUEUES, ROUTING_KEYS, type ServerStatusEvent } from '@minicloud/contracts';
import * as amqp from 'amqplib';
import { config } from '../config';

type AmqpConnection = Awaited<ReturnType<typeof amqp.connect>>;

const COMMAND_KEYS = [
  ROUTING_KEYS.provision,
  ROUTING_KEYS.start,
  ROUTING_KEYS.stop,
  ROUTING_KEYS.delete,
];

@Injectable()
export class RabbitService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitService.name);
  private connection?: AmqpConnection;
  private _channel?: amqp.Channel;

  get channel(): amqp.Channel {
    if (!this._channel) throw new Error('RabbitMQ channel is not ready');
    return this._channel;
  }

  async onModuleInit(): Promise<void> {
    this.connection = await this.connectWithRetry();
    this._channel = await this.connection.createChannel();
    await this.assertTopology(this._channel);
    this.logger.log('Connected to RabbitMQ, topology ready');
  }

  async onModuleDestroy(): Promise<void> {
    await this.connection?.close().catch(() => undefined);
  }

  publishStatus(event: ServerStatusEvent): void {
    this.channel.publish(
      EXCHANGES.events,
      ROUTING_KEYS.status,
      Buffer.from(JSON.stringify(event)),
      {
        contentType: 'application/json',
      },
    );
  }

  private async assertTopology(ch: amqp.Channel): Promise<void> {
    await ch.assertExchange(EXCHANGES.commands, 'direct', { durable: true });
    await ch.assertExchange(EXCHANGES.events, 'fanout', { durable: true });
    await ch.assertExchange(EXCHANGES.retry, 'fanout', { durable: true });
    await ch.assertExchange(EXCHANGES.deadLetter, 'fanout', { durable: true });

    // durable-очередь + persistent-сообщения = команды переживают рестарт брокера.
    // Аргументы очереди фиксируются при создании: повторный assert той же очереди
    // с другими аргументами падает с PRECONDITION_FAILED. Чтобы их поменять
    // (например, RETRY_DELAY_MS), сначала удалите очередь в management UI.
    await ch.assertQueue(QUEUES.serverCommands, {
      durable: true,
      deadLetterExchange: EXCHANGES.deadLetter,
    });
    for (const key of COMMAND_KEYS) {
      await ch.bindQueue(QUEUES.serverCommands, EXCHANGES.commands, key);
    }

    // У очереди задержки намеренно нет консьюмеров. Сообщение лежит здесь
    // messageTtl мс, истекает, и брокер отправляет его как dead letter в
    // minicloud.commands с исходным routing key: отложенный retry на штатных
    // возможностях RabbitMQ, без плагинов и без setTimeout в нашем коде.
    await ch.assertQueue(QUEUES.serverCommandsRetry, {
      durable: true,
      messageTtl: config.retryDelayMs,
      deadLetterExchange: EXCHANGES.commands,
    });
    await ch.bindQueue(QUEUES.serverCommandsRetry, EXCHANGES.retry, '');

    // Последнее пристанище команд, упавших MAX_ATTEMPTS раз. Автоматически её
    // никто не читает: человек смотрит в неё (management UI) и решает, что
    // делать. В MiniCloud поддержка вместо этого пользуется кнопкой "retry".
    await ch.assertQueue(QUEUES.serverCommandsDead, { durable: true });
    await ch.bindQueue(QUEUES.serverCommandsDead, EXCHANGES.deadLetter, '');

    // prefetch ограничивает число неподтверждённых сообщений на этом канале.
    // Без него RabbitMQ вытолкнул бы весь бэклог в память одного воркера, а
    // второму инстансу воркера было бы нечего делать.
    await ch.prefetch(config.prefetch);
  }

  private async connectWithRetry(): Promise<AmqpConnection> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await amqp.connect(config.rabbitUrl);
      } catch (error) {
        if (attempt >= 10) throw error;
        this.logger.warn(`RabbitMQ not ready (attempt ${attempt}), retrying...`);
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }
}
