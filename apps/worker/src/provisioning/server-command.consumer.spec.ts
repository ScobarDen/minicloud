// Тестирует consumer и handler вместе на замоканном AMQP-канале и "таблице" в
// памяти. Ключевой сценарий: одно и то же сообщение provision, доставленное
// дважды, должно создать сервер один раз и получить ack на обе доставки.
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ATTEMPT_HEADER, EXCHANGES, type ServerCommandMessage } from '@minicloud/contracts';
import type { ConsumeMessage } from 'amqplib';
import { DataSource } from 'typeorm';
import { ServerEntity } from '../entities/server.entity';
import { RabbitService } from '../rabbit/rabbit.service';
import { ServerCommandConsumer } from './server-command.consumer';
import { ServerCommandHandler } from './server-command.handler';
import { SimulatedFailureError, Simulator } from './simulator';

function message(command: Partial<ServerCommandMessage>, attempt?: number): ConsumeMessage {
  const body: ServerCommandMessage = {
    messageId: 'm1',
    type: 'provision',
    serverId: 's1',
    requestedBy: 'user:u1',
    occurredAt: new Date().toISOString(),
    ...command,
  };
  return {
    content: Buffer.from(JSON.stringify(body)),
    fields: { routingKey: `server.${body.type}` },
    properties: { headers: attempt ? { [ATTEMPT_HEADER]: attempt } : {} },
  } as unknown as ConsumeMessage;
}

describe('ServerCommandConsumer', () => {
  // Одна строка таблицы `servers`, которую меняет фейковый UPDATE ниже.
  let row: { id: string; ownerId: string; status: string; ip: string | null };
  const events: unknown[] = [];

  const channel = { ack: jest.fn(), nack: jest.fn(), publish: jest.fn() };
  const rabbit = { channel, publishStatus: jest.fn() };
  const simulator = {
    provision: jest.fn(async () => '10.0.0.7'),
    operate: jest.fn(async () => undefined),
  };
  const manager = {
    // Ведёт себя как UPDATE ... WHERE id = ? AND status = ?: совпадает только с текущим статусом.
    update: jest.fn(async (_e: unknown, where: { status: string }, patch: object) => {
      if (where.status !== row.status) return { affected: 0 };
      Object.assign(row, patch);
      return { affected: 1 };
    }),
    create: jest.fn((_e: unknown, data: object) => data),
    save: jest.fn(async (data: object) => events.push(data)),
  };
  const dataSource = {
    transaction: jest.fn((work: (m: typeof manager) => unknown) => work(manager)),
  };
  const repo = { findOneBy: jest.fn(async () => ({ ...row })) };
  let consumer: ServerCommandConsumer;

  beforeEach(async () => {
    jest.clearAllMocks();
    events.length = 0;
    row = { id: 's1', ownerId: 'u1', status: 'pending', ip: null };
    const moduleRef = await Test.createTestingModule({
      providers: [
        ServerCommandConsumer,
        ServerCommandHandler,
        { provide: RabbitService, useValue: rabbit },
        { provide: Simulator, useValue: simulator },
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(ServerEntity), useValue: repo },
      ],
    }).compile();
    consumer = moduleRef.get(ServerCommandConsumer);
  });

  it('provisions once even if the message is delivered twice', async () => {
    const delivery = message({ type: 'provision' });

    await consumer.onMessage(delivery);
    await consumer.onMessage(delivery);

    expect(row).toMatchObject({ status: 'running', ip: '10.0.0.7' });
    expect(simulator.provision).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(2); // pending->provisioning, provisioning->running
    expect(channel.ack).toHaveBeenCalledTimes(2);
    expect(channel.nack).not.toHaveBeenCalled();
  });

  it('sends a failed attempt to the retry exchange with attempt + 1', async () => {
    simulator.provision.mockRejectedValueOnce(new SimulatedFailureError());

    await consumer.onMessage(message({ type: 'provision' }, 1));

    expect(channel.publish).toHaveBeenCalledWith(
      EXCHANGES.retry,
      'server.provision',
      expect.any(Buffer),
      expect.objectContaining({ headers: { [ATTEMPT_HEADER]: 2 } }),
    );
    expect(channel.ack).toHaveBeenCalledTimes(1);
    expect(row.status).toBe('provisioning');
  });

  it('marks the server failed and dead-letters after the last attempt', async () => {
    row.status = 'provisioning';
    simulator.provision.mockRejectedValueOnce(new SimulatedFailureError());

    await consumer.onMessage(message({ type: 'provision' }, 3));

    expect(row.status).toBe('failed');
    expect(channel.nack).toHaveBeenCalledWith(expect.anything(), false, false);
    expect(channel.publish).not.toHaveBeenCalled();
  });

  it('acks on the channel that delivered the message, not on the current one', async () => {
    const deliveringChannel = { ack: jest.fn(), nack: jest.fn(), publish: jest.fn() };

    await consumer.onMessage(
      message({ type: 'provision' }),
      deliveringChannel as unknown as Parameters<typeof consumer.onMessage>[1],
    );

    expect(deliveringChannel.ack).toHaveBeenCalledTimes(1);
    expect(channel.ack).not.toHaveBeenCalled();
  });

  it('dead-letters a message that is not JSON', async () => {
    const garbage = { ...message({}), content: Buffer.from('not json') } as ConsumeMessage;
    await consumer.onMessage(garbage);
    expect(channel.nack).toHaveBeenCalledWith(garbage, false, false);
  });
});
