<!--
  Одна карточка тарифа на витрине; pages/index.vue рендерит её для каждого
  плана из GET /api/v1/plans. Чисто презентационная: принимает prop Plan.
-->
<script setup lang="ts">
import type { Plan } from '@minicloud/api-client';
import { formatPlanSpecs, formatPrice } from '~/utils/format';

defineProps<{ plan: Plan }>();
</script>

<template>
  <article class="plan-card">
    <h2 class="plan-card__name">{{ plan.name }}</h2>
    <p class="plan-card__price">{{ formatPrice(plan.priceMonthly) }}</p>
    <p class="plan-card__specs">{{ formatPlanSpecs(plan) }}</p>
    <NuxtLink class="plan-card__cta" to="/register">Get started</NuxtLink>
  </article>
</template>

<style scoped>
.plan-card {
  background: var(--mc-color-surface);
  border: 1px solid var(--mc-color-border);
  border-radius: var(--mc-radius-lg);
  box-shadow: var(--mc-shadow-card);
  padding: var(--mc-space-6);
  display: flex;
  flex-direction: column;
  gap: var(--mc-space-2);
}
.plan-card__name {
  margin: 0;
  font-size: var(--mc-font-size-lg);
}
.plan-card__price {
  margin: 0;
  font-size: var(--mc-font-size-xl);
  font-weight: 700;
}
.plan-card__specs {
  margin: 0;
  color: var(--mc-color-muted);
}
.plan-card__cta {
  margin-top: var(--mc-space-4);
  padding: var(--mc-space-2) var(--mc-space-4);
  border-radius: var(--mc-radius-md);
  background: var(--mc-color-primary);
  color: var(--mc-color-primary-contrast);
  text-align: center;
  text-decoration: none;
}
</style>
