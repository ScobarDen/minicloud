// GET /api/health (без версии в пути: это инфраструктура, а не продуктовый API).
// docker-compose.yml дёргает его в healthcheck api; остальные сервисы перед
// стартом ждут "healthy". 503, если MySQL или RabbitMQ недоступны, чтобы api,
// который не может делать свою работу, не считался готовым.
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
