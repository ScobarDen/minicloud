// Бизнес-логика серверов: заказ, пользовательские команды (start/stop/delete),
// повтор от поддержки, история. Вызывается из ServersController и SupportService.
// Каждая смена статуса проходит через `transition()`: он сверяется с машиной
// состояний из @minicloud/contracts, в одной транзакции записывает изменение
// и его ServerEvent, а затем объявляет о нём в RabbitMQ.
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

/** Статус, который api ставит сразу; работу позже доделывает worker. */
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
      // Клиенты видят только свои серверы, причём без удалённых; поддержка
      // видит всё. Фильтр живёт в запросе, а не в контроллере, поэтому ни один
      // путь в коде не может о нём забыть.
      where: user.role === 'support' ? {} : { ownerId: user.sub, status: Not('deleted') },
      order: { createdAt: 'DESC' },
      skip: skipOf(query),
      take: query.limit,
    });
  }

  async getVisible(user: JwtPayload, id: string): Promise<ServerEntity> {
    const server = await this.servers.findOneBy({ id });
    // 404, а не 403, для чужого сервера: 403 подтвердил бы, что такой id
    // существует, а этой информации у вызывающего быть не должно.
    if (!server || (user.role !== 'support' && server.ownerId !== user.sub)) {
      throw new NotFoundException('Server not found');
    }
    return server;
  }

  /**
   * Заказ сервера. Только записывает "pending" и ставит реальную работу в
   * очередь: HTTP-запрос возвращает 202 за миллисекунды, а provisioning в
   * worker занимает секунды (в настоящем облаке — минуты). См. docs/adr/0001.
   */
  async order(
    user: JwtPayload,
    dto: CreateServerDto,
    idempotencyKey?: string,
  ): Promise<ServerEntity> {
    const ownerId = user.sub;
    // Идемпотентность: клиент, который отвалился по таймауту и повторяет
    // запрос с тем же ключом, получает сервер, созданный первой попыткой,
    // а не второй.
    if (idempotencyKey) {
      const existing = await this.servers.findOneBy({ ownerId, idempotencyKey });
      if (existing) return existing;
    }
    await this.plans.getById(dto.planId);

    let server: ServerEntity;
    try {
      // Строка сервера и первая строка его истории коммитятся вместе или не
      // коммитятся вовсе: сервера без события "created" не бывает.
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
      // Два параллельных запроса с одним ключом оба прошли проверку выше;
      // уникальный индекс пропустил только одну вставку. Проигравший
      // возвращает сервер победителя.
      if (idempotencyKey && isDuplicateKey(error)) {
        return this.servers.findOneByOrFail({ ownerId, idempotencyKey });
      }
      throw error;
    }

    // Публикация после коммита, поэтому worker никогда не увидит сервер,
    // которого ещё нет. Ждём подтверждения брокера (publisher confirm): если он
    // не принял команду, клиент получит ошибку, а не ложный 202. Дыра "коммит
    // прошёл, публикация не удалась" всё равно остаётся — сервер висит в
    // "pending"; её закрыл бы паттерн outbox, см. docs/adr/0001.
    await this.rabbit.publishCommand('provision', server.id, actorOf(user));
    this.announce(server, null);
    return server;
  }

  async command(user: JwtPayload, id: string, command: UserCommand): Promise<ServerEntity> {
    const server = await this.getVisible(user, id);
    await this.transition(server, COMMAND_TARGET[command], actorOf(user));
    await this.rabbit.publishCommand(command, server.id, actorOf(user));
    return server;
  }

  /** Кнопка "retry" у поддержки: failed -> pending и новая команда provision. */
  async retryProvisioning(id: string, actor: string): Promise<ServerEntity> {
    const server = await this.servers.findOneBy({ id });
    if (!server) throw new NotFoundException('Server not found');
    await this.transition(server, 'pending', actor);
    await this.rabbit.publishCommand('provision', server.id, actor);
    return server;
  }

  async history(user: JwtPayload, id: string): Promise<ServerEventEntity[]> {
    await this.getVisible(user, id);
    return this.events.find({ where: { serverId: id }, order: { createdAt: 'ASC' } });
  }

  private async transition(server: ServerEntity, to: ServerStatus, actor: string): Promise<void> {
    const from = server.status;
    // Бросает InvalidStatusTransitionError; AllExceptionsFilter превращает его в 409.
    assertTransition(from, to);

    await this.dataSource.transaction(async (manager) => {
      // Compare-and-set: UPDATE проходит, только если с момента чтения статус
      // никто не поменял (worker, вторая вкладка). Без статуса в WHERE два
      // клика "stop" могли бы оба пройти assertTransition.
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
