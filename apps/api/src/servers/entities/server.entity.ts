// TypeORM-маппинг таблицы `servers`, сердца домена. У apps/worker есть свой,
// более тонкий ServerEntity над той же таблицей: два сервиса делят базу, но
// владеет её схемой только api (миграции живут здесь).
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

  // Замаплены и сырая FK-колонка, и связь: ownerId удобен для дешёвых условий
  // WHERE, `owner` — для join, когда нужен e-mail.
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

  // Уникален в паре с owner_id (см. миграцию): именно база, а не код,
  // гарантирует, что один Idempotency-Key создаёт не больше одного сервера.
  @Column({ name: 'idempotency_key', type: 'varchar', length: 128, nullable: true })
  idempotencyKey: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 3 })
  updatedAt: Date;

  @OneToMany('ServerEventEntity', (event: ServerEventEntity) => event.server)
  events: ServerEventEntity[];
}
