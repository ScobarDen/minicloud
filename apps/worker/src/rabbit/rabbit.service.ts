// RabbitMQ connection of the worker and the full command topology. Why plain
// amqplib and not @nestjs/microservices: see docs/adr/0002. In short, we want
// to see and control exchanges, DLX arguments, manual ack/nack and the retry
// queue, which the Nest transport hides.
//
// Topology declared here:
//
//   api --server.provision|start|stop|delete--> [minicloud.commands] (direct)
//        --> queue worker.server-commands  (x-dead-letter-exchange = minicloud.dlx)
//              | handler fails, attempt < 3: republish to [minicloud.retry] + ack
//              |    --> queue worker.server-commands.retry (TTL 5s, DLX = minicloud.commands)
//              |    --> after TTL the broker routes it back to the main queue
//              | handler fails, attempt = 3: nack(requeue = false)
//                   --> [minicloud.dlx] (fanout) --> queue worker.server-commands.dlq
//
//   worker --server.status--> [minicloud.events] (fanout) --> each api instance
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

    // durable queue + persistent messages = commands survive a broker restart.
    // Queue arguments are fixed at creation: asserting the same queue later
    // with different arguments fails with PRECONDITION_FAILED. To change them
    // (e.g. RETRY_DELAY_MS) delete the queue in the management UI first.
    await ch.assertQueue(QUEUES.serverCommands, {
      durable: true,
      deadLetterExchange: EXCHANGES.deadLetter,
    });
    for (const key of COMMAND_KEYS) {
      await ch.bindQueue(QUEUES.serverCommands, EXCHANGES.commands, key);
    }

    // The delay queue has no consumers on purpose. A message sits here for
    // messageTtl ms, expires, and the broker dead-letters it to
    // minicloud.commands with its original routing key: a delayed retry made
    // of plain RabbitMQ features, no plugin and no setTimeout in our code.
    await ch.assertQueue(QUEUES.serverCommandsRetry, {
      durable: true,
      messageTtl: config.retryDelayMs,
      deadLetterExchange: EXCHANGES.commands,
    });
    await ch.bindQueue(QUEUES.serverCommandsRetry, EXCHANGES.retry, '');

    // Final resting place of commands that failed MAX_ATTEMPTS times. Nobody
    // consumes it automatically: a human looks at it (management UI) and
    // decides. In MiniCloud support uses the "retry" button instead.
    await ch.assertQueue(QUEUES.serverCommandsDead, { durable: true });
    await ch.bindQueue(QUEUES.serverCommandsDead, EXCHANGES.deadLetter, '');

    // prefetch caps how many unacked messages this channel holds. Without it
    // RabbitMQ would push the whole backlog into one worker's memory, and a
    // second worker instance would get nothing to do.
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
