// The worker's mapping of `server_events`. Every step the worker takes
// (provisioning, running, failed, ...) is appended here with actor "worker",
// so support sees the full history next to the user's own actions.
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
