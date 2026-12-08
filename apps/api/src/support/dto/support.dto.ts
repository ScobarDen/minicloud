// Query DTOs for the support console endpoints. They extend PageQueryDto so
// pagination rules stay identical across all lists.
import { SERVER_STATUSES, type ServerStatus, type StatusSummaryRow } from '@minicloud/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/pagination.dto';

export class UserSearchDto extends PageQueryDto {
  /** Part of an e-mail. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  q?: string;
}

export class ServerSearchDto extends PageQueryDto {
  /** Part of a server name, a server id or an owner e-mail. */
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
