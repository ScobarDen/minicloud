// Unit tests for ServersService: repositories, DataSource and RabbitMQ are
// mocks, so the tests pin down the business rules (idempotency, 202 flow,
// state machine, visibility) without a database or a broker.
import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { InvalidStatusTransitionError, type JwtPayload } from '@minicloud/contracts';
import { DataSource } from 'typeorm';
import { RabbitService } from '../messaging/rabbit.service';
import { PlansService } from '../plans/plans.service';
import { ServerEventEntity } from './entities/server-event.entity';
import { ServerEntity } from './entities/server.entity';
import { ServersService } from './servers.service';

const customer: JwtPayload = { sub: 'u1', email: 'c@x.io', role: 'customer', type: 'access' };

function serverRow(overrides: Partial<ServerEntity> = {}): ServerEntity {
  return Object.assign(new ServerEntity(), {
    id: 's1',
    ownerId: 'u1',
    planId: 'starter',
    name: 'web-1',
    status: 'pending',
    ip: null,
    idempotencyKey: null,
    createdAt: new Date(),
    ...overrides,
  });
}

describe('ServersService', () => {
  const serversRepo = { findOneBy: jest.fn(), findOneByOrFail: jest.fn(), findAndCount: jest.fn() };
  // The transaction mock just runs the callback with a fake EntityManager.
  const manager = {
    create: jest.fn((_entity: unknown, data: object) => ({ ...data })),
    save: jest.fn(async (data: object) => ({ id: 's-new', createdAt: new Date(), ...data })),
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const dataSource = {
    transaction: jest.fn((work: (m: typeof manager) => unknown) => work(manager)),
  };
  const rabbit = { publishCommand: jest.fn(), publishStatus: jest.fn() };
  const plans = { getById: jest.fn() };
  let service: ServersService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ServersService,
        { provide: getRepositoryToken(ServerEntity), useValue: serversRepo },
        { provide: getRepositoryToken(ServerEventEntity), useValue: {} },
        { provide: DataSource, useValue: dataSource },
        { provide: RabbitService, useValue: rabbit },
        { provide: PlansService, useValue: plans },
      ],
    }).compile();
    service = moduleRef.get(ServersService);
  });

  describe('order', () => {
    it('creates a pending server in a transaction and enqueues provisioning', async () => {
      serversRepo.findOneBy.mockResolvedValue(null);

      const server = await service.order(customer, { name: 'web-1', planId: 'starter' }, 'key-1');

      expect(server.status).toBe('pending');
      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      expect(rabbit.publishCommand).toHaveBeenCalledWith('provision', 's-new', 'user:u1');
    });

    it('returns the existing server for a repeated Idempotency-Key', async () => {
      const existing = serverRow({ idempotencyKey: 'key-1' });
      serversRepo.findOneBy.mockResolvedValue(existing);

      const server = await service.order(customer, { name: 'web-1', planId: 'starter' }, 'key-1');

      expect(server).toBe(existing);
      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(rabbit.publishCommand).not.toHaveBeenCalled();
    });
  });

  describe('command', () => {
    it('rejects stopping a server that is still pending', async () => {
      serversRepo.findOneBy.mockResolvedValue(serverRow({ status: 'pending' }));

      await expect(service.command(customer, 's1', 'stop')).rejects.toBeInstanceOf(
        InvalidStatusTransitionError,
      );
      expect(rabbit.publishCommand).not.toHaveBeenCalled();
    });

    it('moves a running server to stopping and enqueues the stop command', async () => {
      serversRepo.findOneBy.mockResolvedValue(serverRow({ status: 'running' }));

      const server = await service.command(customer, 's1', 'stop');

      expect(server.status).toBe('stopping');
      expect(manager.update).toHaveBeenCalledWith(
        ServerEntity,
        { id: 's1', status: 'running' },
        { status: 'stopping' },
      );
      expect(rabbit.publishCommand).toHaveBeenCalledWith('stop', 's1', 'user:u1');
    });
  });

  it("hides another customer's server behind 404", async () => {
    serversRepo.findOneBy.mockResolvedValue(serverRow({ ownerId: 'someone-else' }));
    await expect(service.getVisible(customer, 's1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
