// DTO query-параметров для пагинации page/limit, общий для всех эндпоинтов-списков.
// Почему page/limit, а не курсор: см. docs/adr/0005-api-versioning-and-pagination.md.
// @Type превращает строку "2" из query в число 2 до валидации.
import type { PageQuery } from '@minicloud/contracts';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class PageQueryDto implements PageQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  /** Не больше 100, чтобы один запрос не мог вытянуть всю таблицу. */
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
