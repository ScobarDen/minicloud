// e2e-тесты поверх настоящего HTTP (supertest) с настоящими глобальными
// guard'ами, pipe'ами, фильтром и версионированием из configureApp().
// Подделаны только края: сервисы, которым нужен MySQL или RabbitMQ, заменены
// моками, поэтому тесты запускаются где угодно без Docker.
import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { JwtAuthGuard } from '../src/common/auth/jwt-auth.guard';
import { RolesGuard } from '../src/common/auth/roles.guard';
import { config } from '../src/config';
import { configureApp } from '../src/configure-app';
import { HealthController } from '../src/health/health.controller';
import { RabbitService } from '../src/messaging/rabbit.service';
import { PlanEntity } from '../src/plans/entities/plan.entity';
import { PlansController } from '../src/plans/plans.controller';
import { PlansService } from '../src/plans/plans.service';
import { ServersController } from '../src/servers/servers.controller';
import { ServersService } from '../src/servers/servers.service';

describe('API (e2e)', () => {
  let app: INestApplication;
  let customerToken: string;
  const serversService = { order: jest.fn(), list: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ global: true })],
      controllers: [HealthController, PlansController, AuthController, ServersController],
      providers: [
        PlansService,
        {
          provide: getRepositoryToken(PlanEntity),
          useValue: {
            find: async () => [
              { id: 'nano', name: 'Nano', cpu: 1, ramGb: 1, diskGb: 10, priceMonthly: 3 },
            ],
          },
        },
        { provide: AuthService, useValue: {} },
        { provide: ServersService, useValue: serversService },
        { provide: DataSource, useValue: { query: async () => [1] } },
        { provide: RabbitService, useValue: { isConnected: () => true } },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    customerToken = await moduleRef
      .get(JwtService)
      .signAsync(
        { sub: 'u1', email: 'c@x.io', role: 'customer', type: 'access' },
        { secret: config.jwt.accessSecret },
      );
  });

  afterAll(() => app.close());

  it('GET /api/health is public and unversioned', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', db: true, rabbit: true });
  });

  it('GET /api/v1/plans returns the public price list', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/plans').expect(200);
    expect(res.body).toEqual([expect.objectContaining({ id: 'nano', priceMonthly: 3 })]);
  });

  it('rejects invalid registration with the unified error envelope', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: '1' })
      .expect(400);
    expect(res.body).toMatchObject({
      statusCode: 400,
      message: 'Validation failed',
      path: '/api/v1/auth/register',
    });
    expect(res.body.details).toEqual(expect.arrayContaining([expect.stringContaining('email')]));
  });

  it('protects /servers with JWT', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/servers').expect(401);
    expect(res.body.error).toBe('Unauthorized');
  });

  it('accepts a server order with 202 and forwards the Idempotency-Key', async () => {
    serversService.order.mockResolvedValue({
      id: 's1',
      ownerId: 'u1',
      planId: 'nano',
      name: 'web-1',
      status: 'pending',
      ip: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/servers')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', 'order-42')
      .send({ name: 'web-1', planId: 'nano' })
      .expect(202);

    expect(res.body.status).toBe('pending');
    expect(serversService.order).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'u1' }),
      expect.objectContaining({ name: 'web-1' }),
      'order-42',
    );
  });
});
