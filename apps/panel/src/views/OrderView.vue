<!--
  Order form: pick a plan, name the server, submit. The api answers 202 with a
  "pending" server right away; we jump to its page and watch it come up live.
-->
<script setup lang="ts">
import { ApiClientError, newIdempotencyKey, type Plan } from '@minicloud/api-client';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { api } from '../api';
import { errorMessage } from '../errors';
import { useServersStore } from '../stores/servers';

// Same rule as CreateServerDto in apps/api: checking it here gives instant
// feedback, the api still validates because the browser cannot be trusted.
const NAME_RULE = /^[a-z0-9][a-z0-9-]{2,31}$/;

const servers = useServersStore();
const router = useRouter();
const { t } = useI18n();

const plans = ref<Plan[]>([]);
const planId = ref('');
const name = ref('');
const error = ref<string | null>(null);
const busy = ref(false);
const nameValid = computed(() => NAME_RULE.test(name.value));

// One key per order attempt, not per click: if the request times out and the
// user presses "Order" again, the api sees the same key and returns the
// server from the first attempt instead of creating a second one.
let idempotencyKey = newIdempotencyKey();

onMounted(async () => {
  try {
    plans.value = await api.plans.list();
    planId.value = plans.value[0]?.id ?? '';
  } catch (e) {
    error.value = errorMessage(e);
  }
});

async function submit(): Promise<void> {
  if (!nameValid.value || !planId.value) return;
  error.value = null;
  busy.value = true;
  try {
    const server = await servers.order({ name: name.value, planId: planId.value }, idempotencyKey);
    await router.push({ name: 'server', params: { id: server.id } });
  } catch (e) {
    // A 4xx means the api rejected the order and created nothing, so the next
    // submit is a new order and gets a new key. After a network error or 5xx
    // we cannot know, so the key is kept and a retry stays safe.
    if (e instanceof ApiClientError && e.status < 500) idempotencyKey = newIdempotencyKey();
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="page">
    <h1 class="page__title">{{ t('order.title') }}</h1>
    <p v-if="error" class="alert alert--error">{{ error }}</p>
    <form class="order" @submit.prevent="submit">
      <fieldset class="order__plans">
        <legend class="field__label">{{ t('order.plan') }}</legend>
        <label
          v-for="plan in plans"
          :key="plan.id"
          class="card order__plan"
          :class="{ 'order__plan--selected': plan.id === planId }"
        >
          <input v-model="planId" class="order__radio" type="radio" name="plan" :value="plan.id" />
          <strong>{{ plan.name }}</strong>
          <span>{{ t('order.specs', { cpu: plan.cpu, ram: plan.ramGb, disk: plan.diskGb }) }}</span>
          <span class="order__price">{{
            t('order.perMonth', { price: `$${plan.priceMonthly}` })
          }}</span>
        </label>
      </fieldset>
      <label class="field">
        <span class="field__label">{{ t('order.name') }}</span>
        <input
          v-model.trim="name"
          class="field__input"
          :class="{ 'field__input--invalid': name && !nameValid }"
          placeholder="web-1"
          required
        />
        <span class="field__hint">{{ t('order.nameHint') }}</span>
      </label>
      <button
        class="button button--primary"
        type="submit"
        :disabled="busy || !nameValid || !planId"
      >
        {{ t('order.submit') }}
      </button>
    </form>
  </main>
</template>

<style scoped lang="scss">
.order {
  &__plans {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: var(--mc-space-3);
    margin: 0 0 var(--mc-space-4);
    padding: 0;
    border: 0;
  }

  &__plan {
    display: flex;
    flex-direction: column;
    gap: var(--mc-space-1);
    cursor: pointer;

    &--selected {
      border-color: var(--mc-color-primary);
    }
  }

  &__radio {
    position: absolute;
    opacity: 0;
  }

  &__price {
    color: var(--mc-color-primary);
    font-weight: 600;
  }
}
</style>
