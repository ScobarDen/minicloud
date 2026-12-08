// /api/v1/users: currently just "who am I". The panel and support console call
// it after login and on page reload to restore the session from the token.
import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { JwtPayload, User } from '@minicloud/contracts';
import { CurrentUser } from '../common/auth/auth.decorators';
import { toUser } from '../common/mappers';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  async me(@CurrentUser() user: JwtPayload): Promise<User> {
    return toUser(await this.users.getById(user.sub));
  }
}
