// Доступ к прайс-листу только на чтение. Тарифы меняются только через
// migrations/seed, поэтому методов записи нет: API повторяет то, что
// разрешает бизнес.
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlanEntity } from './entities/plan.entity';

@Injectable()
export class PlansService {
  constructor(@InjectRepository(PlanEntity) private readonly plans: Repository<PlanEntity>) {}

  list(): Promise<PlanEntity[]> {
    return this.plans.find({ order: { priceMonthly: 'ASC' } });
  }

  async getById(id: string): Promise<PlanEntity> {
    const plan = await this.plans.findOneBy({ id });
    if (!plan) throw new NotFoundException(`Plan "${id}" not found`);
    return plan;
  }
}
