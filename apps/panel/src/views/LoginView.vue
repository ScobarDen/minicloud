<!--
  Страница входа в панель. Вызывает auth store, который вызывает api.auth.login.
  Технически войти могут и учётные записи поддержки, поэтому роль проверяется
  здесь: эта панель только для клиентов.
-->
<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { errorMessage } from '../errors';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const router = useRouter();
const route = useRoute();
const { t } = useI18n();

const email = ref('');
const password = ref('');
const error = ref<string | null>(null);
const busy = ref(false);

async function submit(): Promise<void> {
  error.value = null;
  busy.value = true;
  try {
    const user = await auth.login(email.value, password.value);
    if (user.role !== 'customer') {
      auth.logout();
      error.value = t('login.customersOnly');
      return;
    }
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
    await router.push(redirect);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="page login">
    <form class="card login__form" @submit.prevent="submit">
      <h1 class="page__title">{{ t('login.title') }}</h1>
      <p v-if="error" class="alert alert--error">{{ error }}</p>
      <label class="field">
        <span class="field__label">{{ t('login.email') }}</span>
        <input
          v-model="email"
          class="field__input"
          type="email"
          autocomplete="username"
          placeholder="customer@minicloud.local"
          required
        />
      </label>
      <label class="field">
        <span class="field__label">{{ t('login.password') }}</span>
        <input
          v-model="password"
          class="field__input"
          type="password"
          autocomplete="current-password"
          required
        />
      </label>
      <button class="button button--primary" type="submit" :disabled="busy">
        {{ t('login.submit') }}
      </button>
    </form>
  </main>
</template>

<style scoped lang="scss">
.login {
  &__form {
    max-width: 360px;
    margin: var(--mc-space-8) auto 0;
  }
}
</style>
