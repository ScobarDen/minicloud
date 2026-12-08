// The api's only door to RabbitMQ. Two jobs:
//  1. publishCommand(): ServersService calls it after committing a change, so
//     the worker picks the command up from the `minicloud.commands` exchange.
//  2. statusEvents$: every `server.status` event (from the worker or from this
//     api) lands here; the SSE endpoint subscribes and streams it to browsers.
// The path of a status update: worker -> minicloud.events (fanout) -> this
// instance's private queue -> statusEvents$ -> ServersController.stream() -> EventSource.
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

    // assertExchange is idempotent: it creates the exchange or checks that the
    // existing one has the same settings. The worker asserts the same two, so
    // whichever service starts first does not matter.
    await this.channel.assertExchange(EXCHANGES.commands, 'direct', { durable: true });
    await this.channel.assertExchange(EXCHANGES.events, 'fanout', { durable: true });

    // A private queue per api instance: name '' lets the broker generate one,
    // exclusive + autoDelete removes it when this process disconnects. With a
    // fanout exchange every api instance gets every event, so each instance
    // can serve its own SSE clients. A shared named queue would split events
    // between instances instead (competing consumers).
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
      // noAck: a lost UI notification is harmless; the next page load reads
      // the true status from MySQL. Commands, in contrast, are acked manually
      // in the worker because losing them would lose real work.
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
    // persistent: the message is written to disk and survives a broker
    // restart (the queue is durable too, declared by the worker).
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

  // compose starts the api only after RabbitMQ is healthy, but a local
  // `pnpm dev` may race the broker, so a few retries keep startup forgiving.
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
