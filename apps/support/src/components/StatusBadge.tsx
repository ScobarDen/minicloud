// Colored server status label used in the server list and detail page. The
// color comes from @minicloud/ui-tokens, so a status looks the same in panel,
// site and support.
import type { ServerStatus } from '@minicloud/api-client';

export function StatusBadge({ status }: { status: ServerStatus }) {
  return (
    <span className="badge" style={{ background: `var(--mc-status-${status})` }}>
      {status}
    </span>
  );
}
