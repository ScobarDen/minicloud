// DTO ответа для Swagger: CLI-плагин @nestjs/swagger (nest-cli.json) читает
// типы этих свойств при сборке и документирует их в /api/docs, поэтому для
// простых полей не нужен бойлерплейт с @ApiProperty.
import type { Plan } from '@minicloud/contracts';

export class PlanDto implements Plan {
  /** @example starter */
  id: string;
  /** @example Starter */
  name: string;
  cpu: number;
  ramGb: number;
  diskGb: number;
  /** @example 5 */
  priceMonthly: number;
}
