<!--
  The customer's server list (home page of the panel). Reads everything from
  the servers store: the list itself, paging, and live statuses that arrive
  over SSE. Buttons are enabled by the shared state machine (canTransition),
  so the UI offers exactly the commands the api will accept.
-->
<script setup lang="ts">
import { canTransition, type Server } from '@minicloud/api-client';
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import StatusBadge from '../components/StatusBadge.vue';
import { errorMessage } from '../errors';
import { useServersStore } from '../stores/servers';

const servers = useServersStore();
const { t, locale } = useI18n();
const error = ref<string | null>(null);

onMounted(() => load(1));

async function load(page: number): Promise<void> {
  error.value = null;
  try {
    await servers.load(page);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function run(action: 'start' | 'stop' | 'remove', server: Server): Promise<void> {
  if (action === 'remove' && !window.confirm(t('actions.confirmDelete', { name: server.name })))
    return;
  error.value = null;
  try {
    await servers[action](server.id);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

const formatDate = (iso: string) => new Date(iso).toLocaleString(locale.value);
</script>

<template>
  <main class="page servers">
    <h1 class="page__title">{{ t('servers.title') }}</h1>
    <p v-if="error" class="alert alert--error">{{ error }}</p>
    <p v-if="servers.loading && !servers.items.length">{{ t('common.loading') }}</p>
    <p v-else-if="!servers.items.length" class="servers__empty">{{ t('servers.empty') }}</p>

    <table v-else class="card table">
      <thead>
        <tr>
          <th>{{ t('servers.name') }}</th>
          <th>{{ t('servers.plan') }}</th>
          <th>{{ t('servers.status') }}</th>
          <th>{{ t('servers.ip') }}</th>
          <th>{{ t('servers.created') }}</th>
          <th>{{ t('servers.actions') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="server in servers.items" :key="server.id">
          <td>
            <RouterLink :to="{ name: 'server', params: { id: server.id } }">{{
              server.name
            }}</RouterLink>
          </td>
          <td>{{ server.planId }}</td>
          <td><StatusBadge :status="server.status" /></td>
          <td>{{ server.ip ?? '—' }}</td>
          <td>{{ formatDate(server.createdAt) }}</td>
          <td class="servers__actions">
            <button
              class="button button--small"
              type="button"
              :disabled="!canTransition(server.status, 'starting')"
              @click="run('start', server)"
            >
              {{ t('actions.start') }}
            </button>
            <button
              class="button button--small"
              type="button"
              :disabled="!canTransition(server.status, 'stopping')"
              @click="run('stop', server)"
            >
              {{ t('actions.stop') }}
            </button>
            <button
              class="button button--small button--danger"
              type="button"
              :disabled="!canTransition(server.status, 'deleting')"
              @click="run('remove', server)"
            >
              {{ t('actions.delete') }}
            </button>
          </td>
        </tr>
      </tbody>
    </table>

    <nav v-if="servers.pageCount > 1" class="servers__pager">
      <button
        class="button"
        type="button"
        :disabled="servers.page <= 1"
        @click="load(servers.page - 1)"
      >
        {{ t('servers.prev') }}
      </button>
      <span>{{ t('servers.page', { page: servers.page, pages: servers.pageCount }) }}</span>
      <button
        class="button"
        type="button"
        :disabled="servers.page >= servers.pageCount"
        @click="load(servers.page + 1)"
      >
        {{ t('servers.next') }}
      </button>
    </nav>
  </main>
</template>

<style scoped lang="scss">
.servers {
  &__empty {
    color: var(--mc-color-muted);
  }

  &__actions {
    display: flex;
    gap: var(--mc-space-1);
  }

  &__pager {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--mc-space-4);
    margin-top: var(--mc-space-4);
  }
}
</style>
