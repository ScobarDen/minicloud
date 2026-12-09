// TypeORM-маппинг `server_events`: append-only журнал аудита смен статуса.
// Строки вставляют и api (пользовательские команды), и worker (шаги
// provisioning); никто их не обновляет и не удаляет.
import type { ServerStatus } from '@minicloud/contracts';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ServerEntity } from './server.entity';

@Entity('server_events')
export class ServerEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'server_id', type: 'varchar', length: 36 })
  serverId: string;

  @ManyToOne(() => ServerEntity, (server) => server.events, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'server_id' })
  server: ServerEntity;

  /** null для самого первого события, когда сервер создаётся. */
  @Column({ name: 'from_status', type: 'varchar', length: 16, nullable: true })
  fromStatus: ServerStatus | null;

  @Column({ name: 'to_status', type: 'varchar', length: 16 })
  toStatus: ServerStatus;

  @Column({ type: 'varchar', length: 64 })
  actor: string;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;
}
