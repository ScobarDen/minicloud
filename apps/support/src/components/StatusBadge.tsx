// Цветная метка статуса сервера для списка серверов и страницы сервера. Цвет
// берётся из @minicloud/ui-tokens, поэтому статус выглядит одинаково в panel,
// site и support.
import type { ServerStatus } from '@minicloud/api-client';

export function StatusBadge({ status }: { status: ServerStatus }) {
  return (
    <span className="badge" style={{ background: `var(--mc-status-${status})` }}>
      {status}
    </span>
  );
}
