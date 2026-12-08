// The SSE handler is the piece that keeps the list live; this pins down that
// a status event patches the matching server and is remembered as lastEvent.
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useServersStore } from './servers';

describe('servers store', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('applies a status event from SSE to the matching server', () => {
    const store = useServersStore();
    store.items = [
      {
        id: 's1',
        ownerId: 'u1',
        planId: 'nano',
        name: 'web-1',
        status: 'provisioning',
        ip: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    store.applyStatusEvent({
      serverId: 's1',
      ownerId: 'u1',
      fromStatus: 'provisioning',
      toStatus: 'running',
      ip: '10.0.0.5',
      occurredAt: '2026-01-01T00:00:05.000Z',
    });

    expect(store.items[0]).toMatchObject({ status: 'running', ip: '10.0.0.5' });
    expect(store.lastEvent?.serverId).toBe('s1');
  });
});
