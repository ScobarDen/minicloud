// DTO запросов и ответов /servers. Запросы валидирует class-validator; классы
// ответов нужны, чтобы Swagger мог описать payload (CLI-плагин swagger
// превращает типы свойств в схему).
import {
  SERVER_STATUSES,
  type CreateServerRequest,
  type Page,
  type Server,
  type ServerEvent,
  type ServerStatus,
} from '@minicloud/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';

export class CreateServerDto implements CreateServerRequest {
  /** Строчные буквы, цифры и дефисы, как в имени хоста. @example web-1 */
  @Matches(/^[a-z0-9][a-z0-9-]{2,31}$/, {
    message: 'name must be 3-32 chars: lowercase letters, digits, dashes',
  })
  name: string;

  /** @example starter */
  @IsString()
  @MaxLength(32)
  planId: string;
}

export class ServerDto implements Server {
  id: string;
  ownerId: string;
  planId: string;
  name: string;
  @ApiProperty({ enum: SERVER_STATUSES })
  status: ServerStatus;
  ip: string | null;
  createdAt: string;
}

export class ServerEventDto implements ServerEvent {
  id: string;
  serverId: string;
  @ApiProperty({ enum: SERVER_STATUSES, nullable: true })
  fromStatus: ServerStatus | null;
  @ApiProperty({ enum: SERVER_STATUSES })
  toStatus: ServerStatus;
  actor: string;
  createdAt: string;
}

export class ServerPageDto implements Page<Server> {
  @ApiProperty({ type: ServerDto, isArray: true })
  items: ServerDto[];
  page: number;
  limit: number;
  total: number;
}
