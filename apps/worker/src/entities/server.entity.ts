// Собственный маппинг таблицы `servers` на стороне воркера. Он намеренно меньше,
// чем ServerEntity в api: воркер читает и меняет только status и ip. Сама схема
// принадлежит api (миграции лежат в apps/api); эта сущность должна лишь
// оставаться с ней совместимой.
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
