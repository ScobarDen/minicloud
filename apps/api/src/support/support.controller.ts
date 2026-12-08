// /api/v1/support: endpoints only the support role may call. @Roles on the
// class applies to every route; RolesGuard enforces it using the role from
// the JWT. Server history for support reuses GET /servers/:id/events.
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { JwtPayload, Page, Server, StatusSummaryRow, User } from '@minicloud/contracts';
import { CurrentUser, Roles } from '../common/auth/auth.decorators';
import { toServer, toUser } from '../common/mappers';
import { skipOf } from '../common/pagination.dto';
import { ServerDto, ServerPageDto } from '../servers/dto/server.dto';
import { ServersService, actorOf } from '../servers/servers.service';
import { UsersService } from '../users/users.service';
import { ServerSearchDto, StatusSummaryRowDto, UserSearchDto } from './dto/support.dto';
import { SupportService } from './support.service';

@ApiTags('support')
@ApiBearerAuth()
@Roles('support')
@Controller('support')
export class SupportController {
  constructor(
    private readonly support: SupportService,
    private readonly users: UsersService,
    private readonly servers: ServersService,
  ) {}

  @Get('users')
  async searchUsers(@Query() query: UserSearchDto): Promise<Page<User>> {
    const [items, total] = await this.users.search(query.q, skipOf(query), query.limit);
    return { items: items.map(toUser), page: query.page, limit: query.limit, total };
  }

  @Get('servers')
  @ApiOkResponse({ type: ServerPageDto })
  async searchServers(@Query() query: ServerSearchDto): Promise<Page<Server>> {
    const [items, total] = await this.support.searchServers(query);
    return { items: items.map(toServer), page: query.page, limit: query.limit, total };
  }

  @Post('servers/:id/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOkResponse({ type: ServerDto })
  async retry(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Server> {
    return toServer(await this.servers.retryProvisioning(id, actorOf(user)));
  }

  @Get('reports/status-summary')
  @ApiOkResponse({ type: StatusSummaryRowDto, isArray: true })
  statusSummary(): Promise<StatusSummaryRow[]> {
    return this.support.statusSummary();
  }
}
