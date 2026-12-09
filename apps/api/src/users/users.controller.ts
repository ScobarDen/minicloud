// /api/v1/users: пока только "кто я". Панель и консоль поддержки вызывают его
// после входа и при перезагрузке страницы, чтобы восстановить сессию по токену.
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
