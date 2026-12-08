// "Retry provisioning" button of ServerPage. Shown only for failed servers:
// the api's state machine allows failed -> pending only, so offering it for
// any other status would just produce a 409.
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
