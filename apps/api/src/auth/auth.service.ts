// Registration, login and token refresh. Issues two JWTs:
//  - access (15 min): sent with every request, checked by JwtAuthGuard
//    without touching the database;
//  - refresh (7 days): only accepted by POST /auth/refresh to get a new pair.
// Short access + long refresh limits the damage of a leaked access token.
// Simplification: refresh tokens are not stored or rotated server-side, so
// they cannot be revoked before expiry; a real system keeps a token table.
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthTokens, JwtPayload, LoginResponse, User } from '@minicloud/contracts';
import * as bcrypt from 'bcryptjs';
import { config } from '../config';
import { toUser } from '../common/mappers';
import type { UserEntity } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';

const BCRYPT_ROUNDS = 10;

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
  ) {}

  async register(email: string, password: string): Promise<User> {
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    return toUser(await this.users.create(email.toLowerCase(), hash));
  }

  async login(email: string, password: string): Promise<LoginResponse> {
    const user = await this.users.findByEmailWithPassword(email.toLowerCase());
    // Same message for "no such user" and "wrong password", so the endpoint
    // cannot be used to find out which e-mails are registered.
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return { ...(await this.issueTokens(user)), user: toUser(user) };
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(refreshToken, {
        secret: config.jwt.refreshSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (payload.type !== 'refresh') throw new UnauthorizedException('Not a refresh token');
    // Re-read the user: role changes and deletions take effect on refresh.
    return this.issueTokens(await this.users.getById(payload.sub));
  }

  private async issueTokens(user: UserEntity): Promise<AuthTokens> {
    const base = { sub: user.id, email: user.email, role: user.role };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync({ ...base, type: 'access' } satisfies JwtPayload, {
        secret: config.jwt.accessSecret,
        expiresIn: config.jwt.accessTtlSeconds,
      }),
      this.jwt.signAsync({ ...base, type: 'refresh' } satisfies JwtPayload, {
        secret: config.jwt.refreshSecret,
        expiresIn: config.jwt.refreshTtlSeconds,
      }),
    ]);
    return { accessToken, refreshToken };
  }
}
