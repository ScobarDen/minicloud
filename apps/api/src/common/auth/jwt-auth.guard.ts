// Глобальный guard №1 (зарегистрирован как APP_GUARD в AppModule, выполняется
// до RolesGuard). По умолчанию защищён каждый маршрут; @Public() отключает
// защиту. Guard проверяет access-токен и кладёт его payload в request.user —
// так RolesGuard и @CurrentUser() потом узнают, кто вызывает.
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
      // Подпись и срок действия проверяются здесь; обращение к базе не нужно,
      // в этом и весь смысл самодостаточного JWT.
      payload = await this.jwt.verifyAsync<JwtPayload>(token, { secret: config.jwt.accessSecret });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    // Refresh-токен подписан другим секретом, но проверка `type` делает
    // намерение явным и спасает при ошибочно общем секрете в конфиге.
    if (payload.type !== 'access') throw new UnauthorizedException('Not an access token');

    request.user = payload;
    return true;
  }

  private extractToken(request: Request, allowQuery: boolean): string | undefined {
    const [scheme, value] = request.headers.authorization?.split(' ') ?? [];
    if (scheme === 'Bearer' && value) return value;
    // EventSource в браузере не умеет слать заголовки, поэтому только
    // SSE-маршрут принимает ?access_token=. В остальных местах токены в URL
    // оседали бы в логах.
    if (allowQuery && typeof request.query.access_token === 'string') {
      return request.query.access_token;
    }
    return undefined;
  }
}
