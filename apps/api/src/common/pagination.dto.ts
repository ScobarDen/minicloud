// Query DTO for page/limit pagination, reused by every list endpoint. Why
// page/limit and not a cursor: see docs/adr/0005-api-versioning-and-pagination.md.
// @Type converts the query string "2" into the number 2 before validation.
import type { PageQuery } from '@minicloud/contracts';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class PageQueryDto implements PageQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  /** Capped at 100 so one request cannot pull the whole table. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

export function skipOf(query: PageQuery): number {
  return ((query.page ?? 1) - 1) * (query.limit ?? 20);
}
