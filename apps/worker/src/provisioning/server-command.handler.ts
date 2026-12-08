// Domain logic of the worker: what to do for each command type. Knows nothing
// about RabbitMQ acks; it either finishes or throws, and ServerCommandConsumer
// decides between ack, retry and dead-lettering.
//
// Idempotency is the main idea here. RabbitMQ guarantees "at least once": a
// command may arrive twice (redelivery after a crash, a retried publish).
// Every step is therefore a compare-and-set on the current status: if the
// server is no longer in the status the step expects, the step is skipped.
// A duplicate "provision" for a running server does nothing.
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  assertTransition,
  type ServerCommandMessage,
  type ServerCommandType,
  type ServerStatus,
} from '@minicloud/contracts';
import { DataSource, Repository } from 'typeorm';
import { ServerEventEntity } from '../entities/server-event.entity';
import { ServerEntity } from '../entities/server.entity';
import { RabbitService } from '../rabbit/rabbit.service';
import { Simulator } from './simulator';

const ACTOR = 'worker';

/** For start/stop/delete: the status the api left the server in, and where the worker takes it. */
const SIMPLE_STEPS: Record<
  Exclude<ServerCommandType, 'provision'>,
  { from: ServerStatus; to: ServerStatus }
> = {
  start: { from: 'starting', to: 'running' },
  stop: { from: 'stopping', to: 'stopped' },
  delete: { from: 'deleting', to: 'deleted' },
};

@Injectable()
export class ServerCommandHandler {
  private readonly logger = new Logger(ServerCommandHandler.name);

  constructor(
    @InjectRepository(ServerEntity) private readonly servers: Repository<ServerEntity>,
    private readonly dataSource: DataSource,
    private readonly simulator: Simulator,
    private readonly rabbit: RabbitService,
  ) {}

  async handle(command: ServerCommandMessage): Promise<void> {
    const server = await this.servers.findOneBy({ id: command.serverId });
    if (!server) {
      this.logger.warn(`Server ${command.serverId} not found, dropping ${command.type}`);
      return;
    }
    if (command.type === 'provision') return this.provision(server);

    const step = SIMPLE_STEPS[command.type];
    if (server.status !== step.from) return this.skip(command, server);
    await this.simulator.operate();
    await this.transition(server, step.to, step.to === 'deleted' ? { ip: null } : {});
  }

  /** Called by the consumer when the last attempt failed. */
  async giveUp(command: ServerCommandMessage): Promise<void> {
    if (command.type !== 'provision') return;
    const server = await this.servers.findOneBy({ id: command.serverId });
    if (server?.status === 'provisioning') await this.transition(server, 'failed');
  }

  private async provision(server: ServerEntity): Promise<void> {
    // 'pending' = first delivery; 'provisioning' = a retry after a failed
    // attempt. Anything else (running, failed, deleting...) means the job is
    // done or cancelled, so this delivery is a duplicate.
    if (server.status === 'pending') {
      const claimed = await this.transition(server, 'provisioning');
      if (!claimed) return; // another delivery claimed it a moment earlier
    } else if (server.status !== 'provisioning') {
      return this.skip({ type: 'provision' }, server);
    }

    const ip = await this.simulator.provision(); // may throw -> retry
    await this.transition(server, 'running', { ip });
  }

  private skip(command: Pick<ServerCommandMessage, 'type'>, server: ServerEntity): void {
    this.logger.log(`Skip duplicate ${command.type} for ${server.id}: status is ${server.status}`);
  }

  /**
   * Changes the status only if it is still what we read (UPDATE ... WHERE
   * status = :from), records the event in the same transaction and announces
   * it. Returns false when someone else changed the status first.
   */
  private async transition(
    server: ServerEntity,
    to: ServerStatus,
    patch: Partial<Pick<ServerEntity, 'ip'>> = {},
  ): Promise<boolean> {
    const from = server.status;
    assertTransition(from, to);

    const changed = await this.dataSource.transaction(async (manager) => {
      const result = await manager.update(
        ServerEntity,
        { id: server.id, status: from },
        { status: to, ...patch },
      );
      if (!result.affected) return false;
      await manager.save(
        manager.create(ServerEventEntity, {
          serverId: server.id,
          fromStatus: from,
          toStatus: to,
          actor: ACTOR,
        }),
      );
      return true;
    });
    if (!changed) return false;

    Object.assign(server, { status: to, ...patch });
    this.rabbit.publishStatus({
      serverId: server.id,
      ownerId: server.ownerId,
      fromStatus: from,
      toStatus: to,
      ip: server.ip,
      occurredAt: new Date().toISOString(),
    });
    this.logger.log(`${server.id}: ${from} -> ${to}`);
    return true;
  }
}
