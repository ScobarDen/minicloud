// Единственная дверь api в RabbitMQ. Две задачи:
//  1. publishCommand(): ServersService вызывает его после коммита изменения,
//     и worker забирает команду из exchange `minicloud.commands`.
//  2. statusEvents$: сюда попадает каждое событие `server.status` (от worker
//     или от самого api); SSE-эндпоинт подписывается и стримит его в браузеры.
// Путь обновления статуса: worker -> minicloud.events (fanout) -> приватная
// очередь этого инстанса -> statusEvents$ -> ServersController.stream() -> EventSource.
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  COMMAND_ROUTING_KEYS,
  EXCHANGES,
  ROUTING_KEYS,
  SERVER_COMMANDS_QUEUE,
  type ServerCommandMessage,
  type ServerCommandType,
  type ServerStatusEvent,
} from '@minicloud/contracts';
import * as amqp from 'amqplib';
import { randomUUID } from 'node:crypto';
import { Subject } from 'rxjs';
import { config } from '../config';

type AmqpConnection = Awaited<ReturnType<typeof amqp.connect>>;

const STARTUP_ATTEMPTS = 10;
const RETRY_DELAY_MS = 2000;
const MAX_RETRY_DELAY_MS = 30_000;

@Injectable()
export class RabbitService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitService.name);
  private connection?: AmqpConnection;
  // Confirm-канал: каждая публикация ждёт от брокера подтверждения, что
  // сообщение принято (и для persistent записано на диск). Без этого publish()
  // лишь кладёт байты в сокет, и обрыв соединения молча теряет команду.
  private channel?: amqp.ConfirmChannel;
  private shuttingDown = false;
  private reconnectTimer?: NodeJS.Timeout;

  readonly statusEvents$ = new Subject<ServerStatusEvent>();

  async onModuleInit(): Promise<void> {
    // При старте пробуем конечное число раз: если брокера нет совсем, пусть
    // контейнер упадёт и его перезапустит оркестратор, а не висит "живым".
    await this.connect(STARTUP_ATTEMPTS);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    clearTimeout(this.reconnectTimer);
    this.statusEvents$.complete();
    await this.connection?.close().catch(() => undefined);
  }

  /** true, только пока есть живой канал: /api/health отдаёт 503 во время обрыва. */
  isConnected(): boolean {
    return Boolean(this.channel);
  }

  /** Резолвится, когда брокер подтвердил приём команды; иначе — ошибка. */
  publishCommand(type: ServerCommandType, serverId: string, requestedBy: string): Promise<void> {
    const message: ServerCommandMessage = {
      messageId: randomUUID(),
      type,
      serverId,
      requestedBy,
      occurredAt: new Date().toISOString(),
    };
    const channel = this.requireChannel();
    return new Promise((resolve, reject) => {
      channel.publish(
        EXCHANGES.commands,
        ROUTING_KEYS[type],
        this.encode(message),
        // persistent + durable-очередь: команда переживает рестарт брокера.
        { persistent: true, messageId: message.messageId, contentType: 'application/json' },
        (error: unknown) =>
          error ? reject(new Error('RabbitMQ rejected the command')) : resolve(),
      );
    });
  }

  /**
   * Уведомления для UI — без ожидания подтверждения и без ошибки при обрыве:
   * потерянное событие безвредно, следующая загрузка прочитает статус из MySQL.
   */
  publishStatus(event: ServerStatusEvent): void {
    if (!this.channel) {
      this.logger.warn(`RabbitMQ is down, status event for ${event.serverId} dropped`);
      return;
    }
    this.channel.publish(EXCHANGES.events, ROUTING_KEYS.status, this.encode(event), {
      contentType: 'application/json',
    });
  }

  private async connect(maxAttempts: number): Promise<void> {
    const connection = await this.connectWithRetry(maxAttempts);
    const channel = await connection.createConfirmChannel();
    await this.assertTopology(channel);

    // Любая ошибка канала (например, PRECONDITION_FAILED) закрывает только его;
    // закрываем и соединение, чтобы все пути шли через одно переподключение.
    channel.on('close', () => void connection.close().catch(() => undefined));
    connection.on('error', (error: Error) => this.logger.error(`RabbitMQ error: ${error.message}`));
    connection.on('close', () => {
      this.channel = undefined;
      if (this.shuttingDown) return;
      this.logger.warn('RabbitMQ connection lost, reconnecting...');
      this.scheduleReconnect(RETRY_DELAY_MS);
    });

    this.connection = connection;
    this.channel = channel;
    this.logger.log('Connected to RabbitMQ');
  }

  private scheduleReconnect(delayMs: number): void {
    this.reconnectTimer = setTimeout(() => {
      this.connect(1).catch((error: unknown) => {
        this.logger.warn(`Reconnect failed: ${String(error)}`);
        this.scheduleReconnect(Math.min(delayMs * 2, MAX_RETRY_DELAY_MS));
      });
    }, delayMs);
  }

  private async assertTopology(channel: amqp.Channel): Promise<void> {
    // assertExchange/assertQueue идемпотентны: создают объект или проверяют,
    // что у существующего те же настройки, поэтому порядок старта api и
    // worker не важен.
    await channel.assertExchange(EXCHANGES.commands, 'direct', { durable: true });
    await channel.assertExchange(EXCHANGES.events, 'fanout', { durable: true });
    await channel.assertExchange(EXCHANGES.deadLetter, 'fanout', { durable: true });

    // Очередь команд объявляет и api: без неё команда, опубликованная до
    // первого старта worker, ушла бы в exchange без привязок и пропала.
    const { name, options } = SERVER_COMMANDS_QUEUE;
    await channel.assertQueue(name, options);
    for (const key of COMMAND_ROUTING_KEYS) {
      await channel.bindQueue(name, EXCHANGES.commands, key);
    }

    // Своя приватная очередь на каждый инстанс api: с именем '' брокер
    // генерирует его сам, exclusive + autoDelete удаляет очередь, когда этот
    // процесс отключается. С fanout exchange каждый инстанс api получает каждое
    // событие и может обслуживать своих SSE-клиентов. Общая именованная
    // очередь, наоборот, делила бы события между инстансами (competing
    // consumers).
    const { queue } = await channel.assertQueue('', { exclusive: true, autoDelete: true });
    await channel.bindQueue(queue, EXCHANGES.events, ROUTING_KEYS.status);
    await channel.consume(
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
  }

  private encode(payload: unknown): Buffer {
    return Buffer.from(JSON.stringify(payload));
  }

  private requireChannel(): amqp.ConfirmChannel {
    if (!this.channel) throw new Error('RabbitMQ channel is not ready');
    return this.channel;
  }

  // compose запускает api только после того, как RabbitMQ стал healthy, но
  // локальный `pnpm dev` может обогнать брокер, поэтому несколько повторов
  // делают старт снисходительным к этому.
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
