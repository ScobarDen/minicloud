// TypeORM mapping of the `servers` table, the heart of the domain. apps/worker
// has its own slimmer ServerEntity over the same table: two services share the
// database, but only the api owns its schema (migrations live here).
import type { ServerStatus } from '@minicloud/contracts';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PlanEntity } from '../../plans/entities/plan.entity';
import { UserEntity } from '../../users/entities/user.entity';
import type { ServerEventEntity } from './server-event.entity';

@Entity('servers')
export class ServerEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Both the raw FK column and the relation are mapped: ownerId is handy for
  // cheap WHERE clauses, `owner` for joins when we need the e-mail.
  @Column({ name: 'owner_id', type: 'varchar', length: 36 })
  ownerId: string;

  @ManyToOne(() => UserEntity, (user) => user.servers)
  @JoinColumn({ name: 'owner_id' })
  owner: UserEntity;

  @Column({ name: 'plan_id', type: 'varchar', length: 32 })
  planId: string;

  @ManyToOne(() => PlanEntity, (plan) => plan.servers)
  @JoinColumn({ name: 'plan_id' })
  plan: PlanEntity;

  @Column({ type: 'varchar', length: 64 })
  name: string;

  @Column({ type: 'varchar', length: 16 })
  status: ServerStatus;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ip: string | null;

  // Unique together with owner_id (see migration): the database, not the
  // code, guarantees that one Idempotency-Key creates at most one server.
  @Column({ name: 'idempotency_key', type: 'varchar', length: 128, nullable: true })
  idempotencyKey: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 3 })
  updatedAt: Date;

  @OneToMany('ServerEventEntity', (event: ServerEventEntity) => event.server)
  events: ServerEventEntity[];
}
