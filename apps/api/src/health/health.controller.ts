// GET /api/health (no version in the path: infrastructure, not product API).
// docker-compose.yml calls it in the api healthcheck; other services wait for
// "healthy" before they start. 503 when MySQL or RabbitMQ is unreachable, so
// an api that cannot do its job is not reported as ready.
import { Controller, Get, Res, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { HealthResponse } from '@minicloud/contracts';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { Public } from '../common/auth/auth.decorators';
import { RabbitService } from '../messaging/rabbit.service';

@ApiTags('health')
@Public()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rabbit: RabbitService,
  ) {}

  @Get()
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const db = await this.dataSource
      .query('SELECT 1')
      .then(() => true)
      .catch(() => false);
    const rabbit = this.rabbit.isConnected();
    const ok = db && rabbit;
    res.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'degraded', db, rabbit };
  }
}
