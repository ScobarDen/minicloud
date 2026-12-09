// Доменная логика воркера: что делать с каждым типом команды. Про ack в
// RabbitMQ ничего не знает: либо завершается, либо бросает исключение, а
// ServerCommandConsumer выбирает между ack, retry и отправкой в dead letter.
//
// Главная идея здесь — идемпотентность. RabbitMQ гарантирует "at least once":
// команда может прийти дважды (redelivery после падения, повторная публикация).
// Поэтому каждый шаг — compare-and-set по текущему статусу: если сервер уже не
// в том статусе, которого ждёт шаг, шаг пропускается. Дубликат "provision"
// для работающего сервера ничего не делает.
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

/** Для start/stop/delete: статус, в котором api оставил сервер, и куда воркер его переводит. */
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

  /** Вызывается консьюмером, когда последняя попытка не удалась. */
  async giveUp(command: ServerCommandMessage): Promise<void> {
    if (command.type !== 'provision') return;
    const server = await this.servers.findOneBy({ id: command.serverId });
    if (server?.status === 'provisioning') await this.transition(server, 'failed');
  }

  private async provision(server: ServerEntity): Promise<void> {
    // 'pending' — первая доставка; 'provisioning' — retry после неудачной
    // попытки. Всё остальное (running, failed, deleting...) значит, что работа
    // сделана или отменена, так что эта доставка — дубликат.
    if (server.status === 'pending') {
      const claimed = await this.transition(server, 'provisioning');
      if (!claimed) return; // другая доставка захватила его чуть раньше
    } else if (server.status !== 'provisioning') {
      return this.skip({ type: 'provision' }, server);
    }

    const ip = await this.simulator.provision(); // может бросить исключение -> retry
    await this.transition(server, 'running', { ip });
  }

  private skip(command: Pick<ServerCommandMessage, 'type'>, server: ServerEntity): void {
    this.logger.log(`Skip duplicate ${command.type} for ${server.id}: status is ${server.status}`);
  }

  /**
   * Меняет статус, только если он всё ещё тот, что был прочитан (UPDATE ...
   * WHERE status = :from), записывает событие в той же транзакции и публикует
   * его. Возвращает false, если кто-то другой изменил статус раньше.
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
