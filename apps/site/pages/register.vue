<!--
  Страница регистрации. Форма отправляется из браузера через api-client на
  /api/v1/auth/register этого Nuxt-сервера, который проксирует запрос в apps/api.
  После успеха пользователь входит в панель (apps/panel).
-->
<script setup lang="ts">
import { ApiClientError } from '@minicloud/api-client';
import { reactive, ref, useApi, useRuntimeConfig, useSeoMeta } from '#imports';

const api = useApi();
const { public: publicConfig } = useRuntimeConfig();

const form = reactive({ email: '', password: '', confirm: '' });
const errors = ref<string[]>([]);
const submitting = ref(false);
const registeredEmail = ref<string | null>(null);

useSeoMeta({
  title: 'Create an account',
  description: 'Sign up for MiniCloud and order your first server.',
  ogTitle: 'Create a MiniCloud account',
  ogDescription: 'Sign up for MiniCloud and order your first server.',
});

async function submit() {
  errors.value = [];
  // Быстрые проверки для мгновенной обратной связи; api валидирует повторно и
  // является источником истины (детали его 400 тоже показываются ниже).
  if (form.password.length < 8) errors.value.push('Password must be at least 8 characters');
  if (form.password !== form.confirm) errors.value.push('Passwords do not match');
  if (errors.value.length) return;

  submitting.value = true;
  try {
    const user = await api.auth.register({ email: form.email, password: form.password });
    registeredEmail.value = user.email;
  } catch (error) {
    errors.value =
      error instanceof ApiClientError
        ? (error.body.details ?? [error.body.message])
        : ['Network error, please try again'];
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section class="register">
    <h1>Create an account</h1>
    <div v-if="registeredEmail" class="register__success">
      <p>Welcome aboard, {{ registeredEmail }}!</p>
      <a class="register__button" :href="publicConfig.panelUrl">Log in to the panel</a>
    </div>
    <form v-else class="register__form" novalidate @submit.prevent="submit">
      <label class="register__field">
        Email
        <input v-model="form.email" type="email" autocomplete="email" required />
      </label>
      <label class="register__field">
        Password
        <input v-model="form.password" type="password" autocomplete="new-password" required />
      </label>
      <label class="register__field">
        Confirm password
        <input v-model="form.confirm" type="password" autocomplete="new-password" required />
      </label>
      <ul v-if="errors.length" class="register__errors">
        <li v-for="message in errors" :key="message">{{ message }}</li>
      </ul>
      <button class="register__button" type="submit" :disabled="submitting">
        {{ submitting ? 'Creating…' : 'Sign up' }}
      </button>
    </form>
  </section>
</template>

<style scoped>
.register {
  max-width: 400px;
}
.register__form {
  display: flex;
  flex-direction: column;
  gap: var(--mc-space-4);
}
.register__field {
  display: flex;
  flex-direction: column;
  gap: var(--mc-space-1);
  font-size: var(--mc-font-size-sm);
}
.register__field input {
  padding: var(--mc-space-2) var(--mc-space-3);
  border: 1px solid var(--mc-color-border);
  border-radius: var(--mc-radius-md);
  font: inherit;
}
.register__errors {
  margin: 0;
  padding-left: var(--mc-space-4);
  color: var(--mc-color-danger);
}
.register__button {
  display: inline-block;
  padding: var(--mc-space-2) var(--mc-space-4);
  border: none;
  border-radius: var(--mc-radius-md);
  background: var(--mc-color-primary);
  color: var(--mc-color-primary-contrast);
  font: inherit;
  text-decoration: none;
  cursor: pointer;
}
.register__button:disabled {
  opacity: 0.6;
}
.register__success {
  color: var(--mc-color-success);
}
</style>
