// Demo data: 3 plans, a customer, a support user and 5 servers with history.
// Run by the `migrate` service right after migrations (`pnpm seed`).
// Idempotent: if plans already exist it does nothing, so restarting the
// stack never duplicates data.
// Logins: customer@minicloud.local / support@minicloud.local, password "password123".
import 'reflect-metadata';
import type { ServerStatus } from '@minicloud/contracts';
import * as bcrypt from 'bcryptjs';
import { PlanEntity } from '../plans/entities/plan.entity';
import { ServerEventEntity } from '../servers/entities/server-event.entity';
import { ServerEntity } from '../servers/entities/server.entity';
import { UserEntity } from '../users/entities/user.entity';
import dataSource from './data-source';

const PASSWORD = 'password123';

// Each demo server with the path of statuses it went through.
const DEMO_SERVERS: { name: string; planId: string; path: ServerStatus[]; ip: string | null }[] = [
  {
    name: 'web-1',
    planId: 'starter',
    path: ['pending', 'provisioning', 'running'],
    ip: '10.0.0.11',
  },
  { name: 'db-1', planId: 'pro', path: ['pending', 'provisioning', 'running'], ip: '10.0.0.12' },
  {
    name: 'staging-1',
    planId: 'nano',
    path: ['pending', 'provisioning', 'running', 'stopping', 'stopped'],
    ip: '10.0.0.13',
  },
  { name: 'broken-1', planId: 'starter', path: ['pending', 'provisioning', 'failed'], ip: null },
  {
    name: 'old-1',
    planId: 'nano',
    path: ['pending', 'provisioning', 'running', 'deleting', 'deleted'],
    ip: null,
  },
];

async function seed(): Promise<void> {
  await dataSource.initialize();
  try {
    if ((await dataSource.getRepository(PlanEntity).count()) > 0) {
      console.log('Seed: data already present, skipping');
      return;
    }

    await dataSource.transaction(async (manager) => {
      await manager.save(PlanEntity, [
        { id: 'nano', name: 'Nano', cpu: 1, ramGb: 1, diskGb: 10, priceMonthly: 3 },
        { id: 'starter', name: 'Starter', cpu: 1, ramGb: 2, diskGb: 25, priceMonthly: 5 },
        { id: 'pro', name: 'Pro', cpu: 4, ramGb: 8, diskGb: 160, priceMonthly: 20 },
      ]);

      const passwordHash = await bcrypt.hash(PASSWORD, 10);
      const customer = await manager.save(
        manager.create(UserEntity, {
          email: 'customer@minicloud.local',
          passwordHash,
          role: 'customer',
        }),
      );
      await manager.save(
        manager.create(UserEntity, {
          email: 'support@minicloud.local',
          passwordHash,
          role: 'support',
        }),
      );

      for (const demo of DEMO_SERVERS) {
        const server = await manager.save(
          manager.create(ServerEntity, {
            ownerId: customer.id,
            planId: demo.planId,
            name: demo.name,
            status: demo.path[demo.path.length - 1],
            ip: demo.ip,
            idempotencyKey: null,
          }),
        );
        let from: ServerStatus | null = null;
        for (const to of demo.path) {
          const actor =
            to === 'pending' || to === 'stopping' || to === 'deleting'
              ? `user:${customer.id}`
              : 'worker';
          await manager.save(
            manager.create(ServerEventEntity, {
              serverId: server.id,
              fromStatus: from,
              toStatus: to,
              actor,
            }),
          );
          from = to;
        }
      }
    });
    console.log(
      'Seed: done. Log in as customer@minicloud.local or support@minicloud.local /',
      PASSWORD,
    );
  } finally {
    await dataSource.destroy();
  }
}

seed().catch((error: unknown) => {
  console.error('Seed failed', error);
  process.exit(1);
});
