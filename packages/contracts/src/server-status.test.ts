// Guards the state machine against accidental edits: every transition the
// domain promises must stay allowed, and dead ends must stay dead.
import { describe, expect, it } from 'vitest';
import { SERVER_STATUSES, assertTransition, canTransition } from './server-status';

describe('server status machine', () => {
  it('allows the happy provisioning path', () => {
    expect(canTransition('pending', 'provisioning')).toBe(true);
    expect(canTransition('provisioning', 'running')).toBe(true);
  });

  it('allows deleting from every live status', () => {
    for (const status of SERVER_STATUSES) {
      if (status === 'deleting' || status === 'deleted') continue;
      expect(canTransition(status, 'deleting')).toBe(true);
    }
  });

  it('rejects skipping steps', () => {
    expect(() => assertTransition('pending', 'running')).toThrow(/pending.*running/);
    expect(canTransition('deleted', 'pending')).toBe(false);
  });
});
