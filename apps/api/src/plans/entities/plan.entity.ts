// TypeORM mapping of the `plans` table (created in migrations/…-InitSchema.ts).
// Column names are snake_case in MySQL and camelCase in code; `name:` on each
// column makes that mapping explicit instead of relying on a naming strategy.
import { Column, Entity, OneToMany, PrimaryColumn } from 'typeorm';
import type { ServerEntity } from '../../servers/entities/server.entity';

@Entity('plans')
export class PlanEntity {
  /** Human-readable slug ("starter"), chosen by us, so not generated. */
  @PrimaryColumn({ type: 'varchar', length: 32 })
  id: string;

  @Column({ type: 'varchar', length: 64 })
  name: string;

  @Column({ type: 'int' })
  cpu: number;

  @Column({ name: 'ram_gb', type: 'int' })
  ramGb: number;

  @Column({ name: 'disk_gb', type: 'int' })
  diskGb: number;

  // int, not decimal: mysql2 returns DECIMAL as a string, which would leak
  // into the API as "9.00". Whole currency units are enough for a sandbox.
  @Column({ name: 'price_monthly', type: 'int' })
  priceMonthly: number;

  // String-based relation target avoids a circular import between entity files.
  @OneToMany('ServerEntity', (server: ServerEntity) => server.plan)
  servers: ServerEntity[];
}
