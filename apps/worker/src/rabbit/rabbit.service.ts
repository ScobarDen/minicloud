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
import {
  COMMAND_ROUTING_KEYS,
  EXCHANGES,
  QUEUES,
  ROUTING_KEYS,
  SERVER_COMMANDS_QUEUE,
  type ServerStatusEvent,
} from '@minicloud/contracts';
import * as amqp from 'amqplib';
import { config } from '../config';

type AmqpConnection = Awaited<ReturnType<typeof amqp.connect>>;
type ChannelListener = (channel: amqp.Channel) => Promise<void>;

const STARTUP_ATTEMPTS = 10;
const RETRY_DELAY_MS = 2000;
const MAX_RETRY_DELAY_MS = 30_000;

@Injectable()
export class RabbitService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitService.name);
  private connection?: AmqpConnection;
  private _channel?: amqp.Channel;
  private readonly listeners: ChannelListener[] = [];
  private shuttingDown = false;
  private reconnectTimer?: NodeJS.Timeout;

  get channel(): amqp.Channel {
    if (!this._channel) throw new Error('RabbitMQ channel is not ready');
    return this._channel;
  }

  async onModuleInit(): Promise<void> {
    await this.connect(STARTUP_ATTEMPTS);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    clearTimeout(this.reconnectTimer);
    await this.connection?.close().catch(() => undefined);
  }

  /**
   * Вызывает listener с текущим каналом и повторно — с каждым новым после
   * переподключения. Подписка consume живёт на канале, поэтому после обрыва её
   * надо оформить заново, иначе воркер молча перестанет читать очередь.
   */
  async onChannel(listener: ChannelListener): Promise<void> {
    this.listeners.push(listener);
    if (this._channel) await listener(this._channel);
  }

  /** Уведомление для UI: при обрыве теряется без ошибки, статус всё равно лежит в MySQL. */
  publishStatus(event: ServerStatusEvent): void {
    if (!this._channel) {
      this.logger.warn(`RabbitMQ is down, status event for ${event.serverId} dropped`);
      return;
    }
    this._channel.publish(
      EXCHANGES.events,
      ROUTING_KEYS.status,
      Buffer.from(JSON.stringify(event)),
      { contentType: 'application/json' },
    );
  }

  private async connect(maxAttempts: number): Promise<void> {
    const connection = await this.connectWithRetry(maxAttempts);
    const channel = await connection.createChannel();
    await this.assertTopology(channel);

    // Ошибка канала закрывает только его; закрываем и соединение, чтобы все
    // пути восстановления шли через одно переподключение.
    channel.on('close', () => void connection.close().catch(() => undefined));
    connection.on('error', (error: Error) => this.logger.error(`RabbitMQ error: ${error.message}`));
    connection.on('close', () => {
      // Неподтверждённые сообщения брокер вернёт в очередь и доставит заново:
      // at-least-once + идемпотентный handler.
      this._channel = undefined;
      if (this.shuttingDown) return;
      this.logger.warn('RabbitMQ connection lost, reconnecting...');
      this.scheduleReconnect(RETRY_DELAY_MS);
    });

    this.connection = connection;
    this._channel = channel;
    for (const listener of this.listeners) await listener(channel);
    this.logger.log('Connected to RabbitMQ, topology ready');
  }

  private scheduleReconnect(delayMs: number): void {
    this.reconnectTimer = setTimeout(() => {
      this.connect(1).catch((error: unknown) => {
        this.logger.warn(`Reconnect failed: ${String(error)}`);
        this.scheduleReconnect(Math.min(delayMs * 2, MAX_RETRY_DELAY_MS));
      });
    }, delayMs);
  }

  private async assertTopology(ch: amqp.Channel): Promise<void> {
    await ch.assertExchange(EXCHANGES.commands, 'direct', { durable: true });
    await ch.assertExchange(EXCHANGES.events, 'fanout', { durable: true });
    await ch.assertExchange(EXCHANGES.retry, 'fanout', { durable: true });
    await ch.assertExchange(EXCHANGES.deadLetter, 'fanout', { durable: true });

    // durable-очередь + persistent-сообщения = команды переживают рестарт брокера.
    // Её же объявляет api (параметры общие, из contracts): повторный assert с
    // другими аргументами падает с PRECONDITION_FAILED.
    const { name, options } = SERVER_COMMANDS_QUEUE;
    await ch.assertQueue(name, options);
    for (const key of COMMAND_ROUTING_KEYS) {
      await ch.bindQueue(name, EXCHANGES.commands, key);
    }

    // У очереди задержки намеренно нет консьюмеров. Сообщение лежит здесь
    // messageTtl мс, истекает, и брокер отправляет его как dead letter в
    // minicloud.commands с исходным routing key: отложенный retry на штатных
    // возможностях RabbitMQ, без плагинов и без setTimeout в нашем коде.
    // Аргументы очереди фиксируются при создании: чтобы поменять RETRY_DELAY_MS,
    // сначала удалите очередь в management UI.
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

  private async connectWithRetry(maxAttempts: number): Promise<AmqpConnection> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await amqp.connect(config.rabbitUrl);
      } catch (error) {
        if (attempt >= maxAttempts) throw error;
        this.logger.warn(`RabbitMQ not ready (attempt ${attempt}), retrying...`);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    }
  }
}
