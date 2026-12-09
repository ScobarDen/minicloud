// DTO query-параметров для эндпоинтов консоли поддержки. Наследуют PageQueryDto,
// чтобы правила пагинации были одинаковыми во всех списках.
import { SERVER_STATUSES, type ServerStatus, type StatusSummaryRow } from '@minicloud/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/pagination.dto';

export class UserSearchDto extends PageQueryDto {
  /** Часть e-mail. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  q?: string;
}

export class ServerSearchDto extends PageQueryDto {
  /** Часть имени сервера, id сервера или e-mail владельца. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  q?: string;

  @IsOptional()
  @IsIn(SERVER_STATUSES)
  @ApiProperty({ enum: SERVER_STATUSES, required: false })
  status?: ServerStatus;
}

export class StatusSummaryRowDto implements StatusSummaryRow {
  planId: string;
  planName: string;
  @ApiProperty({ enum: SERVER_STATUSES })
  status: ServerStatus;
  count: number;
}
