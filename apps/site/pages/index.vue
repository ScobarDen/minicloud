<!--
  Главная страница витрины: прайс-лист, отрендеренный на сервере, чтобы
  поисковики и превью ссылок видели реальные планы в HTML. Данные приходят из
  GET /api/v1/plans через composables/useApi.ts.
-->
<script setup lang="ts">
// Явный #imports вместо автоимпортов: новичкам проще читать, а общий для
// репозитория конфиг ESLint видит эти имена.
import { useApi, useAsyncData, useSeoMeta } from '#imports';
import PlanCard from '~/components/PlanCard.vue';

const api = useApi();

// "Список" витрины — это планы, а не серверы. Подход Nuxt: useAsyncData
// выполняется на сервере во время SSR, результат сериализуется в payload
// страницы и переиспользуется при hydration, так что браузер не запрашивает
// его повторно. Панель же загружает серверы в action Pinia-стора после
// монтирования и обновляет их из SSE; support держит их в кэше TanStack Query
// с перезапросами.
const { data: plans, error } = await useAsyncData('plans', () => api.plans.list());

useSeoMeta({
  title: 'Cloud servers in seconds',
  description:
    'Simple virtual servers with honest monthly prices. Pick a plan and start in seconds.',
  ogTitle: 'MiniCloud: cloud servers in seconds',
  ogDescription: 'Simple virtual servers with honest monthly prices.',
  ogType: 'website',
});
</script>

<template>
  <section class="plans">
    <h1 class="plans__title">Cloud servers in seconds</h1>
    <p class="plans__lead">Pick a plan, order a server, watch it come alive in your panel.</p>
    <p v-if="error" class="plans__error">
      Plans are unavailable right now. Please try again later.
    </p>
    <div v-else class="plans__grid">
      <PlanCard v-for="plan in plans" :key="plan.id" :plan="plan" />
    </div>
  </section>
</template>

<style scoped>
.plans__title {
  font-size: var(--mc-font-size-xl);
  margin-bottom: var(--mc-space-2);
}
.plans__lead {
  color: var(--mc-color-muted);
  margin-bottom: var(--mc-space-8);
}
.plans__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: var(--mc-space-6);
}
.plans__error {
  color: var(--mc-color-danger);
}
</style>
