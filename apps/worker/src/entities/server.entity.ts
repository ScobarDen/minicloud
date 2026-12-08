// The worker's own mapping of the `servers` table. It is deliberately smaller
// than the api's ServerEntity: the worker reads and changes only status and
// ip. The schema itself belongs to the api (migrations live in apps/api);
// this entity must just stay compatible with it.
import type { ServerStatus } from '@minicloud/contracts';
import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity('servers')
export class ServerEntity {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ name: 'owner_id', type: 'varchar', length: 36 })
  ownerId: string;

  @Column({ type: 'varchar', length: 16 })
  status: ServerStatus;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ip: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 3 })
  updatedAt: Date;
}
