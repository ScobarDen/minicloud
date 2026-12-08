<!--
  Root component: header (nav, language switcher, logout) and <RouterView>.
  It also owns the SSE connection lifetime: open while logged in, closed on
  logout, so whichever view is shown gets live updates through the store.
-->
<script setup lang="ts">
import { watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { saveLocale, type Locale } from './i18n';
import { useAuthStore } from './stores/auth';
import { useServersStore } from './stores/servers';

const auth = useAuthStore();
const servers = useServersStore();
const router = useRouter();
const { t, locale } = useI18n();

watch(
  () => auth.isAuthenticated,
  (loggedIn) => {
    if (loggedIn) {
      if (!auth.user) void auth.restoreUser();
      servers.connectStream();
    } else {
      servers.disconnectStream();
    }
  },
  { immediate: true },
);

function changeLocale(event: Event): void {
  const value = (event.target as HTMLSelectElement).value as Locale;
  locale.value = value;
  saveLocale(value);
}

async function logout(): Promise<void> {
  auth.logout();
  await router.push({ name: 'login' });
}
</script>

<template>
  <header class="app-header">
    <span class="app-header__brand">MiniCloud</span>
    <nav v-if="auth.isAuthenticated" class="app-header__nav">
      <RouterLink class="app-header__link" :to="{ name: 'servers' }">{{
        t('app.servers')
      }}</RouterLink>
      <RouterLink class="app-header__link" :to="{ name: 'order' }">{{ t('app.order') }}</RouterLink>
    </nav>
    <span class="app-header__spacer" />
    <span v-if="auth.user" class="app-header__user">{{ auth.user.email }}</span>
    <select
      class="app-header__locale"
      :aria-label="t('app.language')"
      :value="locale"
      @change="changeLocale"
    >
      <option value="en">EN</option>
      <option value="ru">RU</option>
    </select>
    <button v-if="auth.isAuthenticated" class="button button--small" type="button" @click="logout">
      {{ t('app.logout') }}
    </button>
  </header>
  <RouterView />
</template>

<style scoped lang="scss">
.app-header {
  display: flex;
  align-items: center;
  gap: var(--mc-space-4);
  padding: var(--mc-space-3) var(--mc-space-6);
  background: var(--mc-color-surface);
  border-bottom: 1px solid var(--mc-color-border);

  &__brand {
    font-weight: 700;
    color: var(--mc-color-primary);
  }

  &__nav {
    display: flex;
    gap: var(--mc-space-4);
  }

  &__link {
    color: var(--mc-color-text);
    text-decoration: none;

    &.router-link-exact-active {
      color: var(--mc-color-primary);
    }
  }

  &__spacer {
    flex: 1;
  }

  &__user {
    font-size: var(--mc-font-size-sm);
    color: var(--mc-color-muted);
  }
}
</style>
