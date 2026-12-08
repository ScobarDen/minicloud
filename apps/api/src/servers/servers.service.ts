// Business logic of servers: ordering, user commands (start/stop/delete),
// support retry, history. Called by ServersController and SupportService.
// Every status change goes through `transition()`, which consults the state
// machine from @minicloud/contracts, writes the change and its ServerEvent in
// one transaction, then announces it on RabbitMQ.
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  assertTransition,
  type JwtPayload,
  type PageQuery,
  type ServerCommandType,
  type ServerStatus,
} from '@minicloud/contracts';
import { DataSource, Not, QueryFailedError, Repository } from 'typeorm';
import { skipOf } from '../common/pagination.dto';
import { RabbitService } from '../messaging/rabbit.service';
import { PlansService } from '../plans/plans.service';
import type { CreateServerDto } from './dto/server.dto';
import { ServerEventEntity } from './entities/server-event.entity';
import { ServerEntity } from './entities/server.entity';

export type UserCommand = Exclude<ServerCommandType, 'provision'>;

/** The status the api sets right away; the worker finishes the job later. */
const COMMAND_TARGET: Record<UserCommand, ServerStatus> = {
  start: 'starting',
  stop: 'stopping',
  delete: 'deleting',
};

export const actorOf = (user: JwtPayload) => `user:${user.sub}`;

function isDuplicateKey(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code === 'ER_DUP_ENTRY'
  );
}

@Injectable()
export class ServersService {
  constructor(
    @InjectRepository(ServerEntity) private readonly servers: Repository<ServerEntity>,
    @InjectRepository(ServerEventEntity) private readonly events: Repository<ServerEventEntity>,
    private readonly dataSource: DataSource,
    private readonly plans: PlansService,
    private readonly rabbit: RabbitService,
  ) {}

  list(user: JwtPayload, query: PageQuery): Promise<[ServerEntity[], number]> {
    return this.servers.findAndCount({
      // Customers see only their own servers and not the deleted ones;
      // support sees everything. The filter lives in the query, not in the
      // controller, so no code path can forget it.
      where: user.role === 'support' ? {} : { ownerId: user.sub, status: Not('deleted') },
      order: { createdAt: 'DESC' },
      skip: skipOf(query),
      take: query.limit,
    });
  }

  async getVisible(user: JwtPayload, id: string): Promise<ServerEntity> {
    const server = await this.servers.findOneBy({ id });
    // 404, not 403, for someone else's server: a 403 would confirm that the
    // id exists, which is information the caller should not have.
    if (!server || (user.role !== 'support' && server.ownerId !== user.sub)) {
      throw new NotFoundException('Server not found');
    }
    return server;
  }

  /**
   * Order a server. Only writes "pending" and enqueues the real work: the
   * HTTP request returns 202 in milliseconds while provisioning takes seconds
   * (minutes in a real cloud) in the worker. See docs/adr/0001.
   */
  async order(
    user: JwtPayload,
    dto: CreateServerDto,
    idempotencyKey?: string,
  ): Promise<ServerEntity> {
    const ownerId = user.sub;
    // Idempotency: a client that timed out and retries with the same key gets
    // the server created by the first attempt instead of a second one.
    if (idempotencyKey) {
      const existing = await this.servers.findOneBy({ ownerId, idempotencyKey });
      if (existing) return existing;
    }
    await this.plans.getById(dto.planId);

    let server: ServerEntity;
    try {
      // Server row and its first history row are committed together or not
      // at all: there is never a server without the "created" event.
      server = await this.dataSource.transaction(async (manager) => {
        const created = await manager.save(
          manager.create(ServerEntity, {
            ownerId,
            planId: dto.planId,
            name: dto.name,
            status: 'pending',
            ip: null,
            idempotencyKey: idempotencyKey ?? null,
          }),
        );
        await manager.save(
          manager.create(ServerEventEntity, {
            serverId: created.id,
            fromStatus: null,
            toStatus: 'pending',
            actor: actorOf(user),
          }),
        );
        return created;
      });
    } catch (error) {
      // Two parallel requests with one key both passed the check above; the
      // unique index let only one insert win. The loser returns the winner.
      if (idempotencyKey && isDuplicateKey(error)) {
        return this.servers.findOneByOrFail({ ownerId, idempotencyKey });
      }
      throw error;
    }

    // Published after commit, so the worker never sees a server that does not
    // exist yet. The opposite gap (commit ok, publish lost) leaves the server
    // in "pending"; the outbox pattern would close it, see docs/adr/0001.
    this.rabbit.publishCommand('provision', server.id, actorOf(user));
    this.announce(server, null);
    return server;
  }

  async command(user: JwtPayload, id: string, command: UserCommand): Promise<ServerEntity> {
    const server = await this.getVisible(user, id);
    await this.transition(server, COMMAND_TARGET[command], actorOf(user));
    this.rabbit.publishCommand(command, server.id, actorOf(user));
    return server;
  }

  /** Support's "retry" button: failed -> pending and a fresh provision command. */
  async retryProvisioning(id: string, actor: string): Promise<ServerEntity> {
    const server = await this.servers.findOneBy({ id });
    if (!server) throw new NotFoundException('Server not found');
    await this.transition(server, 'pending', actor);
    this.rabbit.publishCommand('provision', server.id, actor);
    return server;
  }

  async history(user: JwtPayload, id: string): Promise<ServerEventEntity[]> {
    await this.getVisible(user, id);
    return this.events.find({ where: { serverId: id }, order: { createdAt: 'ASC' } });
  }

  private async transition(server: ServerEntity, to: ServerStatus, actor: string): Promise<void> {
    const from = server.status;
    // Throws InvalidStatusTransitionError; AllExceptionsFilter turns it into 409.
    assertTransition(from, to);

    await this.dataSource.transaction(async (manager) => {
      // Compare-and-set: the UPDATE succeeds only if nobody (the worker, a
      // second tab) changed the status since we read it. Without the status
      // in WHERE, two "stop" clicks could both pass assertTransition.
      const result = await manager.update(
        ServerEntity,
        { id: server.id, status: from },
        { status: to },
      );
      if (!result.affected) {
        throw new ConflictException('Server status changed meanwhile, reload and try again');
      }
      await manager.save(
        manager.create(ServerEventEntity, {
          serverId: server.id,
          fromStatus: from,
          toStatus: to,
          actor,
        }),
      );
    });

    server.status = to;
    this.announce(server, from);
  }

  private announce(server: ServerEntity, from: ServerStatus | null): void {
    this.rabbit.publishStatus({
      serverId: server.id,
      ownerId: server.ownerId,
      fromStatus: from,
      toStatus: server.status,
      ip: server.ip,
      occurredAt: new Date().toISOString(),
    });
  }
}
