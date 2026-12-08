<!--
  Home page of the storefront: the price list, server-side rendered so search
  engines and link previews see real plans in the HTML. Data comes from
  GET /api/v1/plans through composables/useApi.ts.
-->
<script setup lang="ts">
// Explicit #imports instead of relying on auto-imports: easier to read
// for newcomers, and the repo-wide ESLint config sees the names.
import { useApi, useAsyncData, useSeoMeta } from '#imports';
import PlanCard from '~/components/PlanCard.vue';

const api = useApi();

// The storefront's "list" is plans, not servers. Nuxt way: useAsyncData runs
// on the server during SSR, the result is serialized into the page payload
// and reused on hydration, so the browser does not fetch it again. The panel
// instead loads servers in a Pinia store action after mount and patches them
// from SSE; support keeps them in the TanStack Query cache with refetching.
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
