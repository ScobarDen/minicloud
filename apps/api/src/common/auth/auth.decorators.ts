// Decorators that controllers put on routes to talk to the global guards:
// @Public() skips JWT, @Roles() limits a route to roles, @AllowQueryToken()
// lets SSE pass the token in the URL, @CurrentUser() injects the JWT payload.
// They only attach metadata; JwtAuthGuard and RolesGuard read it via Reflector.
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
