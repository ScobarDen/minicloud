// Запросы для консоли поддержки (apps/support). Здесь появляется QueryBuilder:
// поиск через join и агрегатный отчёт неудобно выражать опциями find(), зато
// естественно — в SQL-подобном коде билдера.
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { StatusSummaryRow } from '@minicloud/contracts';
import { Repository } from 'typeorm';
import { skipOf } from '../common/pagination.dto';
import { ServerEntity } from '../servers/entities/server.entity';
import type { ServerSearchDto } from './dto/support.dto';

@Injectable()
export class SupportService {
  constructor(@InjectRepository(ServerEntity) private readonly servers: Repository<ServerEntity>) {}

  searchServers(query: ServerSearchDto): Promise<[ServerEntity[], number]> {
    const qb = this.servers
      .createQueryBuilder('server')
      // innerJoin (а не ...AndSelect): фильтруем по e-mail владельца, но
      // колонки владельца в результате не нужны.
      .innerJoin('server.owner', 'owner')
      .orderBy('server.createdAt', 'DESC')
      .skip(skipOf(query))
      .take(query.limit);

    if (query.q) {
      // Именованные параметры (:q) экранирует драйвер: никогда не склеивайте
      // пользовательский ввод со строкой SQL.
      qb.andWhere('(server.name LIKE :q OR server.id = :exact OR owner.email LIKE :q)', {
        q: `%${query.q}%`,
        exact: query.q,
      });
    }
    if (query.status) {
      qb.andWhere('server.status = :status', { status: query.status });
    }
    return qb.getManyAndCount();
  }

  /** Отчёт: сколько серверов каждого тарифа находится в каждом статусе. */
  async statusSummary(): Promise<StatusSummaryRow[]> {
    const rows = await this.servers
      .createQueryBuilder('server')
      .innerJoin('server.plan', 'plan')
      .select('plan.id', 'planId')
      .addSelect('plan.name', 'planName')
      .addSelect('server.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('plan.id')
      .addGroupBy('plan.name')
      .addGroupBy('server.status')
      .orderBy('plan.id')
      .addOrderBy('server.status')
      .getRawMany<{
        planId: string;
        planName: string;
        status: StatusSummaryRow['status'];
        count: string;
      }>();

    // getRawMany возвращает сырые значения драйвера: COUNT(*) приходит строкой.
    return rows.map((row) => ({ ...row, count: Number(row.count) }));
  }
}
