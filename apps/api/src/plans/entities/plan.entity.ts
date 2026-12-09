// TypeORM-маппинг таблицы `plans` (создаётся в migrations/…-InitSchema.ts).
// Имена колонок в MySQL в snake_case, а в коде в camelCase; `name:` у каждой
// колонки делает это соответствие явным, а не полагается на naming strategy.
import { Column, Entity, OneToMany, PrimaryColumn } from 'typeorm';
import type { ServerEntity } from '../../servers/entities/server.entity';

@Entity('plans')
export class PlanEntity {
  /** Человекочитаемый slug ("starter"), выбираем его сами, поэтому не генерируется. */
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

  // int, а не decimal: mysql2 возвращает DECIMAL строкой, и она протекла бы
  // в API как "9.00". Для песочницы хватает целых денежных единиц.
  @Column({ name: 'price_monthly', type: 'int' })
  priceMonthly: number;

  // Цель связи, заданная строкой, избавляет от циклического импорта между файлами сущностей.
  @OneToMany('ServerEntity', (server: ServerEntity) => server.plan)
  servers: ServerEntity[];
}
