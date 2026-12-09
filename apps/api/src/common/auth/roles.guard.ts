// Глобальный guard №2, выполняется после того, как JwtAuthGuard заполнил
// request.user из токена. Роль читается прямо из payload JWT, а не из базы:
// дёшево, но смена роли вступает в силу только после истечения access-токена
// (по умолчанию 15 минут). Здесь такой компромисс приемлем.
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { JwtPayload, UserRole } from '@minicloud/contracts';
import { ROLES_KEY } from './auth.decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles?.length) return true;

    const user = context.switchToHttp().getRequest<{ user?: JwtPayload }>().user;
    if (user && roles.includes(user.role)) return true;
    throw new ForbiddenException(`Requires role: ${roles.join(' or ')}`);
  }
}
