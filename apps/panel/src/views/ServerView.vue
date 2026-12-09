<!--
  Один сервер: подробности и история ServerEvent (кто и из какого статуса в
  какой его перевёл). Когда приходит SSE-событие для этого сервера, lastEvent в
  store меняется и страница перезагружает данные, так что история растёт вживую.
-->
<script setup lang="ts">
import type { Server, ServerEvent } from '@minicloud/api-client';
import { onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import StatusBadge from '../components/StatusBadge.vue';
import { errorMessage } from '../errors';
import { useServersStore } from '../stores/servers';

const props = defineProps<{ id: string }>();

const servers = useServersStore();
const { t, locale } = useI18n();
const server = ref<Server | null>(null);
const events = ref<ServerEvent[]>([]);
const error = ref<string | null>(null);

async function load(): Promise<void> {
  try {
    [server.value, events.value] = await Promise.all([
      api.servers.get(props.id),
      api.servers.events(props.id),
    ]);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

onMounted(load);
watch(
  () => servers.lastEvent,
  (event) => {
    if (event?.serverId === props.id) void load();
  },
);

const formatDate = (iso: string) => new Date(iso).toLocaleString(locale.value);
</script>

<template>
  <main class="page">
    <RouterLink :to="{ name: 'servers' }">← {{ t('server.back') }}</RouterLink>
    <p v-if="error" class="alert alert--error">{{ error }}</p>
    <template v-if="server">
      <h1 class="page__title server__title">
        {{ server.name }}
        <StatusBadge :status="server.status" />
      </h1>
      <dl class="card server__details">
        <dt>{{ t('servers.plan') }}</dt>
        <dd>{{ server.planId }}</dd>
        <dt>{{ t('servers.ip') }}</dt>
        <dd>{{ server.ip ?? '—' }}</dd>
        <dt>{{ t('servers.created') }}</dt>
        <dd>{{ formatDate(server.createdAt) }}</dd>
      </dl>
      <h2>{{ t('server.history') }}</h2>
      <table class="card table">
        <thead>
          <tr>
            <th>{{ t('server.when') }}</th>
            <th>{{ t('server.from') }}</th>
            <th>{{ t('server.to') }}</th>
            <th>{{ t('server.actor') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="event in events" :key="event.id">
            <td>{{ formatDate(event.createdAt) }}</td>
            <td><StatusBadge v-if="event.fromStatus" :status="event.fromStatus" /></td>
            <td><StatusBadge :status="event.toStatus" /></td>
            <td>{{ event.actor }}</td>
          </tr>
        </tbody>
      </table>
    </template>
    <p v-else-if="!error">{{ t('common.loading') }}</p>
  </main>
</template>

<style scoped lang="scss">
.server {
  &__title {
    display: flex;
    align-items: center;
    gap: var(--mc-space-3);
    margin-top: var(--mc-space-4);
  }

  &__details {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--mc-space-2) var(--mc-space-6);

    dt {
      color: var(--mc-color-muted);
    }

    dd {
      margin: 0;
    }
  }
}
</style>
