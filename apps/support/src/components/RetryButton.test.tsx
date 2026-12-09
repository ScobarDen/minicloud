// Действие повтора должно существовать только для серверов в статусе failed —
// в соответствии с единственным переходом failed -> pending в машине состояний.
import type { Server } from '@minicloud/api-client';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RetryButton } from './RetryButton';

const server: Server = {
  id: 's1',
  ownerId: 'u1',
  planId: 'starter',
  name: 'web-1',
  status: 'failed',
  ip: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('RetryButton', () => {
  afterEach(cleanup);

  it('is shown for a failed server and calls onRetry', () => {
    const onRetry = vi.fn();
    render(<RetryButton server={server} pending={false} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry provisioning' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('is hidden for any other status', () => {
    render(
      <RetryButton server={{ ...server, status: 'running' }} pending={false} onRetry={() => {}} />,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
