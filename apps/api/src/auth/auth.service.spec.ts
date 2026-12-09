// Unit-тесты AuthService с замоканным UsersService: без базы, но с настоящими
// bcrypt и JwtService, так что содержимое токенов проверяется по-честному.
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import { config } from '../config';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const user = {
    id: 'u1',
    email: 'customer@minicloud.local',
    role: 'customer' as const,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    passwordHash: bcrypt.hashSync('password123', 4),
  };
  const users = { findByEmailWithPassword: jest.fn(), getById: jest.fn() };
  let auth: AuthService;
  let jwt: JwtService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [AuthService, JwtService, { provide: UsersService, useValue: users }],
    }).compile();
    auth = moduleRef.get(AuthService);
    jwt = moduleRef.get(JwtService);
  });

  it('issues an access token that carries the role', async () => {
    users.findByEmailWithPassword.mockResolvedValue(user);

    const result = await auth.login(user.email, 'password123');

    const payload = await jwt.verifyAsync(result.accessToken, { secret: config.jwt.accessSecret });
    expect(payload).toMatchObject({ sub: 'u1', role: 'customer', type: 'access' });
    expect(result.user).not.toHaveProperty('passwordHash');
  });

  it('rejects a wrong password with 401', async () => {
    users.findByEmailWithPassword.mockResolvedValue(user);
    await expect(auth.login(user.email, 'nope-nope')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('does not accept an access token as a refresh token', async () => {
    users.findByEmailWithPassword.mockResolvedValue(user);
    const { accessToken } = await auth.login(user.email, 'password123');
    await expect(auth.refresh(accessToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
