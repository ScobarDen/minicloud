// /api/v1/servers: всё, что клиент делает с серверами, плюс SSE-стрим живых
// обновлений статуса. Пользователи поддержки ходят в те же маршруты и видят
// все серверы (видимость по роли решает ServersService).
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Sse,
  type MessageEvent,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { JwtPayload, Page, Server, ServerEvent } from '@minicloud/contracts';
import { filter, map, type Observable } from 'rxjs';
import { AllowQueryToken, CurrentUser } from '../common/auth/auth.decorators';
import { toServer, toServerEvent } from '../common/mappers';
import { PageQueryDto } from '../common/pagination.dto';
import { RabbitService } from '../messaging/rabbit.service';
import { CreateServerDto, ServerDto, ServerEventDto, ServerPageDto } from './dto/server.dto';
import { ServersService } from './servers.service';

@ApiTags('servers')
@ApiBearerAuth()
@Controller('servers')
export class ServersController {
  constructor(
    private readonly servers: ServersService,
    private readonly rabbit: RabbitService,
  ) {}

  /**
   * Server-Sent Events: один длинный HTTP-ответ, сервер пишет по строке
   * `data: {...}` на каждую смену статуса. Проще WebSockets, потому что трафик
   * односторонний, а EventSource переподключается сам.
   * Объявлен до маршрутов с `:id`, чтобы "stream" никогда не разбирался как id.
   */
  @Sse('stream')
  @AllowQueryToken()
  stream(@CurrentUser() user: JwtPayload): Observable<MessageEvent> {
    return this.rabbit.statusEvents$.pipe(
      filter((event) => user.role === 'support' || event.ownerId === user.sub),
      map((event) => ({ data: event })),
    );
  }

  @Get()
  @ApiOkResponse({ type: ServerPageDto })
  async list(@CurrentUser() user: JwtPayload, @Query() query: PageQueryDto): Promise<Page<Server>> {
    const [items, total] = await this.servers.list(user, query);
    return { items: items.map(toServer), page: query.page, limit: query.limit, total };
  }

  /**
   * 202 Accepted, а не 201 Created: запрос принят и строка сервера существует,
   * но сам сервер ещё не готов. Клиент следит за прогрессом через SSE или
   * опрашивая GET /servers/:id.
   */
  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Any unique string, e.g. a UUID',
  })
  @ApiAcceptedResponse({ type: ServerDto })
  async create(
    @CurrentUser() user: JwtPayload,
    @Body() body: CreateServerDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<Server> {
    if (
      idempotencyKey !== undefined &&
      (idempotencyKey.length === 0 || idempotencyKey.length > 128)
    ) {
      throw new BadRequestException('Idempotency-Key must be 1-128 characters');
    }
    return toServer(await this.servers.order(user, body, idempotencyKey));
  }

  @Get(':id')
  @ApiOkResponse({ type: ServerDto })
  async get(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Server> {
    return toServer(await this.servers.getVisible(user, id));
  }

  @Get(':id/events')
  @ApiOkResponse({ type: ServerEventDto, isArray: true })
  async events(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ServerEvent[]> {
    return (await this.servers.history(user, id)).map(toServerEvent);
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiAcceptedResponse({ type: ServerDto })
  async start(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Server> {
    return toServer(await this.servers.command(user, id, 'start'));
  }

  @Post(':id/stop')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiAcceptedResponse({ type: ServerDto })
  async stop(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Server> {
    return toServer(await this.servers.command(user, id, 'stop'));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiAcceptedResponse({ type: ServerDto })
  async remove(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Server> {
    return toServer(await this.servers.command(user, id, 'delete'));
  }
}
