// Мапперы сущность -> контракт. Контроллеры никогда не возвращают сущности
// напрямую: в них есть связи, объекты Date и (у пользователей) хеш пароля.
// Маппинг здесь держит формат на проводе в точности равным @minicloud/contracts.
import type { Plan, Server, ServerEvent, User } from '@minicloud/contracts';
import type { PlanEntity } from '../plans/entities/plan.entity';
import type { ServerEventEntity } from '../servers/entities/server-event.entity';
import type { ServerEntity } from '../servers/entities/server.entity';
import type { UserEntity } from '../users/entities/user.entity';

export const toPlan = (p: PlanEntity): Plan => ({
  id: p.id,
  name: p.name,
  cpu: p.cpu,
  ramGb: p.ramGb,
  diskGb: p.diskGb,
  priceMonthly: p.priceMonthly,
});

export const toUser = (u: UserEntity): User => ({
  id: u.id,
  email: u.email,
  role: u.role,
  createdAt: u.createdAt.toISOString(),
});

export const toServer = (s: ServerEntity): Server => ({
  id: s.id,
  ownerId: s.ownerId,
  planId: s.planId,
  name: s.name,
  status: s.status,
  ip: s.ip,
  createdAt: s.createdAt.toISOString(),
});

export const toServerEvent = (e: ServerEventEntity): ServerEvent => ({
  id: e.id,
  serverId: e.serverId,
  fromStatus: e.fromStatus,
  toStatus: e.toStatus,
  actor: e.actor,
  createdAt: e.createdAt.toISOString(),
});
