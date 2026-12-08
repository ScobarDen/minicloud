// Response DTO for Swagger: the @nestjs/swagger CLI plugin (nest-cli.json)
// reads these property types at build time and documents them in /api/docs,
// so no @ApiProperty boilerplate is needed for plain fields.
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
