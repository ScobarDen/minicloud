// /api/v1/plans: публичный прайс-лист. Сайт на Nuxt рендерит его на сервере,
// панель показывает в форме заказа.
import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Plan } from '@minicloud/contracts';
import { Public } from '../common/auth/auth.decorators';
import { toPlan } from '../common/mappers';
import { PlanDto } from './dto/plan.dto';
import { PlansService } from './plans.service';

@ApiTags('plans')
@Public()
@Controller('plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  @ApiOkResponse({ type: PlanDto, isArray: true })
  async list(): Promise<Plan[]> {
    return (await this.plans.list()).map(toPlan);
  }
}
