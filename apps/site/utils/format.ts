// Чистые хелперы отображения планов, используются в components/PlanCard.vue.
// Не зависят от фреймворка, чтобы их можно было тестировать без Nuxt.
import type { Plan } from '@minicloud/api-client';

export function formatPrice(priceMonthly: number): string {
  return `$${priceMonthly} / mo`;
}

export function formatPlanSpecs(plan: Pick<Plan, 'cpu' | 'ramGb' | 'diskGb'>): string {
  return `${plan.cpu} vCPU · ${plan.ramGb} GB RAM · ${plan.diskGb} GB SSD`;
}
