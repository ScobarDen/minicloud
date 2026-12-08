// Pure display helpers for plans, used by components/PlanCard.vue.
// Kept framework-free so they can be unit-tested without Nuxt.
import type { Plan } from '@minicloud/api-client';

export function formatPrice(priceMonthly: number): string {
  return `$${priceMonthly} / mo`;
}

export function formatPlanSpecs(plan: Pick<Plan, 'cpu' | 'ramGb' | 'diskGb'>): string {
  return `${plan.cpu} vCPU · ${plan.ramGb} GB RAM · ${plan.diskGb} GB SSD`;
}
