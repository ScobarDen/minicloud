// Queries for the support console (apps/support). This is where the
// QueryBuilder shows up: searches across a join and an aggregate report are
// awkward with find() options but natural in SQL-like builder code.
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
      // innerJoin (not ...AndSelect): we filter by owner e-mail but do not
      // need the owner columns in the result.
      .innerJoin('server.owner', 'owner')
      .orderBy('server.createdAt', 'DESC')
      .skip(skipOf(query))
      .take(query.limit);

    if (query.q) {
      // Named parameters (:q) are escaped by the driver: never concatenate
      // user input into the SQL string.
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

  /** Report: how many servers of each plan sit in each status. */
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

    // getRawMany returns raw driver values: COUNT(*) arrives as a string.
    return rows.map((row) => ({ ...row, count: Number(row.count) }));
  }
}
