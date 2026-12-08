<!--
  Colored, translated server status. Used in the server list and on the
  server page. The color comes from the shared token --mc-status-<status>,
  so the same status looks the same in panel and support.
-->
<script setup lang="ts">
import type { ServerStatus } from '@minicloud/api-client';
import { useI18n } from 'vue-i18n';

defineProps<{ status: ServerStatus }>();

const { t } = useI18n();
</script>

<template>
  <span
    class="status-badge"
    :class="`status-badge--${status}`"
    :style="{ '--badge-color': `var(--mc-status-${status})` }"
  >
    {{ t(`status.${status}`) }}
  </span>
</template>

<style scoped lang="scss">
.status-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--mc-space-1);
  padding: 2px var(--mc-space-2);
  border-radius: 999px;
  font-size: var(--mc-font-size-sm);
  color: var(--badge-color);
  background: color-mix(in srgb, var(--badge-color) 12%, transparent);

  &::before {
    content: '';
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--badge-color);
  }

  // Transitional statuses pulse: the worker is busy with this server.
  &--pending,
  &--provisioning,
  &--starting,
  &--stopping,
  &--deleting {
    &::before {
      animation: status-badge-pulse 1s ease-in-out infinite alternate;
    }
  }
}

@keyframes status-badge-pulse {
  to {
    opacity: 0.3;
  }
}
</style>
