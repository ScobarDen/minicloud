// TypeORM mapping of the `users` table. The only entity that holds a secret
// (passwordHash); UsersService maps it to the public `User` contract before
// anything leaves the api.
import type { UserRole } from '@minicloud/contracts';
import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import type { ServerEntity } from '../../servers/entities/server.entity';

@Entity('users')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email: string;

  // select: false keeps the hash out of every query unless a caller asks for
  // it explicitly (only AuthService.login does).
  @Column({ name: 'password_hash', type: 'varchar', length: 100, select: false })
  passwordHash: string;

  @Column({ type: 'varchar', length: 16, default: 'customer' })
  role: UserRole;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;

  @OneToMany('ServerEntity', (server: ServerEntity) => server.owner)
  servers: ServerEntity[];
}
