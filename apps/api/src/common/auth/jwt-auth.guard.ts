// Global guard #1 (registered as APP_GUARD in AppModule, runs before
// RolesGuard). Every route is protected by default; @Public() opts out. It
// verifies the access token and puts its payload on request.user, which is
// how RolesGuard and @CurrentUser() later learn who is calling.
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { JwtPayload } from '@minicloud/contracts';
import type { Request } from 'express';
import { config } from '../../config';
import { ALLOW_QUERY_TOKEN_KEY, IS_PUBLIC_KEY } from './auth.decorators';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: JwtPayload }>();
    const allowQuery = this.reflector.getAllAndOverride<boolean>(ALLOW_QUERY_TOKEN_KEY, targets);
    const token = this.extractToken(request, allowQuery);
    if (!token) throw new UnauthorizedException('Missing access token');

    let payload: JwtPayload;
    try {
      // Signature and expiry are checked here; no database call is needed,
      // which is the whole point of a self-contained JWT.
      payload = await this.jwt.verifyAsync<JwtPayload>(token, { secret: config.jwt.accessSecret });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    // A refresh token is signed with another secret, but checking `type` too
    // makes the intent obvious and survives a misconfigured shared secret.
    if (payload.type !== 'access') throw new UnauthorizedException('Not an access token');

    request.user = payload;
    return true;
  }

  private extractToken(request: Request, allowQuery: boolean): string | undefined {
    const [scheme, value] = request.headers.authorization?.split(' ') ?? [];
    if (scheme === 'Bearer' && value) return value;
    // EventSource in the browser cannot send headers, so the SSE route alone
    // accepts ?access_token=. Elsewhere tokens in URLs would end up in logs.
    if (allowQuery && typeof request.query.access_token === 'string') {
      return request.query.access_token;
    }
    return undefined;
  }
}
