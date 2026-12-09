// Кнопка "Retry provisioning" на ServerPage. Показывается только для серверов в
// статусе failed: машина состояний api разрешает только failed -> pending, так что
// для любого другого статуса она лишь привела бы к 409.
import type { Server } from '@minicloud/api-client';

interface Props {
  server: Server;
  pending: boolean;
  onRetry: () => void;
}

export function RetryButton({ server, pending, onRetry }: Props) {
  if (server.status !== 'failed') return null;
  return (
    <button className="button button--primary" disabled={pending} onClick={onRetry}>
      {pending ? 'Retrying…' : 'Retry provisioning'}
    </button>
  );
}
