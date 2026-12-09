// Маппинг `server_events` на стороне воркера. Каждый шаг воркера
// (provisioning, running, failed, ...) дописывается сюда с actor "worker",
// чтобы поддержка видела полную историю рядом с действиями самого пользователя.
import type { ServerStatus } from '@minicloud/contracts';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('server_events')
export class ServerEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'server_id', type: 'varchar', length: 36 })
  serverId: string;

  @Column({ name: 'from_status', type: 'varchar', length: 16, nullable: true })
  fromStatus: ServerStatus | null;

  @Column({ name: 'to_status', type: 'varchar', length: 16 })
  toStatus: ServerStatus;

  @Column({ type: 'varchar', length: 64 })
  actor: string;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;
}
