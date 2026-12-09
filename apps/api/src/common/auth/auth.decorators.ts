// Декораторы, которые контроллеры вешают на маршруты, чтобы общаться с
// глобальными guard'ами: @Public() пропускает проверку JWT, @Roles() ограничивает
// маршрут ролями, @AllowQueryToken() разрешает SSE передавать токен в URL,
// @CurrentUser() внедряет payload JWT. Они только навешивают метаданные;
// JwtAuthGuard и RolesGuard читают их через Reflector.
import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { JwtPayload, UserRole } from '@minicloud/contracts';

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';
export const ALLOW_QUERY_TOKEN_KEY = 'allowQueryToken';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const AllowQueryToken = () => SetMetadata(ALLOW_QUERY_TOKEN_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): JwtPayload =>
    ctx.switchToHttp().getRequest<{ user: JwtPayload }>().user,
);
