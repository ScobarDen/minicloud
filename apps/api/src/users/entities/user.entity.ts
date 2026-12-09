// TypeORM-маппинг таблицы `users`. Единственная сущность, хранящая секрет
// (passwordHash); UsersService маппит её в публичный контракт `User`, прежде
// чем что-либо покинет api.
import type { UserRole } from '@minicloud/contracts';
import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import type { ServerEntity } from '../../servers/entities/server.entity';

@Entity('users')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email: string;

  // select: false убирает хеш из всех запросов, если вызывающий не попросит
  // его явно (так делает только AuthService.login).
  @Column({ name: 'password_hash', type: 'varchar', length: 100, select: false })
  passwordHash: string;

  @Column({ type: 'varchar', length: 16, default: 'customer' })
  role: UserRole;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;

  @OneToMany('ServerEntity', (server: ServerEntity) => server.owner)
  servers: ServerEntity[];
}
