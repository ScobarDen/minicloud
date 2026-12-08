// Data access for users. AuthService uses it for login/registration,
// SupportService for search, UsersController for /users/me. All password
// handling stays in AuthService; this service only stores the hash.
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { UserRole } from '@minicloud/contracts';
import { Like, Repository } from 'typeorm';
import { UserEntity } from './entities/user.entity';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(UserEntity) private readonly users: Repository<UserEntity>) {}

  async getById(id: string): Promise<UserEntity> {
    const user = await this.users.findOneBy({ id });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  /** The only query that selects passwordHash (hidden by `select: false`). */
  findByEmailWithPassword(email: string): Promise<UserEntity | null> {
    return this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
  }

  async create(
    email: string,
    passwordHash: string,
    role: UserRole = 'customer',
  ): Promise<UserEntity> {
    if (await this.users.existsBy({ email })) {
      throw new ConflictException('Email is already registered');
    }
    return this.users.save(this.users.create({ email, passwordHash, role }));
  }

  search(q: string | undefined, skip: number, take: number): Promise<[UserEntity[], number]> {
    return this.users.findAndCount({
      where: q ? { email: Like(`%${q}%`) } : {},
      order: { createdAt: 'DESC' },
      skip,
      take,
    });
  }
}
