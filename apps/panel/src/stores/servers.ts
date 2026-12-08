// Pinia store (options style) for the customer's servers: the paged list,
// commands (order/start/stop/delete) and live status updates over SSE.
// Views only read state and call actions; every HTTP call goes through the
// shared api-client in ../api.ts, so the store holds no URLs or headers.
import type { CreateServerRequest, Server, ServerStatusEvent } from '@minicloud/api-client';
import { defineStore } from 'pinia';
import { api } from '../api';
import { useAuthStore } from './auth';

// Kept outside state: an EventSource is a browser handle, not data to render,
// and Vue should not wrap it in a reactive proxy.
let stream: EventSource | null = null;

export const useServersStore = defineStore('servers', {
  state: () => ({
    items: [] as Server[],
    page: 1,
    limit: 10,
    total: 0,
    loading: false,
    /** Last SSE event; ServerView watches it to reload the history of its server. */
    lastEvent: null as ServerStatusEvent | null,
  }),

  getters: {
    pageCount: (state) => Math.max(1, Math.ceil(state.total / state.limit)),
  },

  actions: {
    // Vue/Pinia: the list is fetched in the browser after mount and lives in
    // this store, which we refresh by hand (load) and patch from SSE. Nuxt
    // (apps/site) fetches on the server with useAsyncData and ships HTML ready;
    // React (apps/support) lets the TanStack Query cache own fetching,
    // caching and refetching.
    async load(page?: number): Promise<void> {
      this.loading = true;
      try {
        const result = await api.servers.list({ page: page ?? this.page, limit: this.limit });
        this.items = result.items;
        this.page = result.page;
        this.total = result.total;
      } finally {
        this.loading = false;
      }
    },

    /** The caller owns the idempotency key, so a retried submit reuses it. */
    async order(request: CreateServerRequest, idempotencyKey: string): Promise<Server> {
      const server = await api.servers.create(request, idempotencyKey);
      this.upsert(server);
      return server;
    },

    async start(id: string): Promise<void> {
      this.upsert(await api.servers.start(id));
    },

    async stop(id: string): Promise<void> {
      this.upsert(await api.servers.stop(id));
    },

    async remove(id: string): Promise<void> {
      this.upsert(await api.servers.remove(id));
    },

    upsert(server: Server): void {
      const index = this.items.findIndex((item) => item.id === server.id);
      if (index >= 0) this.items[index] = server;
      else this.items.unshift(server);
    },

    applyStatusEvent(event: ServerStatusEvent): void {
      this.lastEvent = event;
      const item = this.items.find((server) => server.id === event.serverId);
      if (!item) return;
      item.status = event.toStatus;
      item.ip = event.ip;
    },

    /**
     * Opens the live status stream. Path of one update: worker -> RabbitMQ
     * (minicloud.events) -> api's RabbitService -> GET /servers/stream (SSE)
     * -> this EventSource -> applyStatusEvent -> every view re-renders.
     */
    connectStream(): void {
      const auth = useAuthStore();
      if (stream || !auth.accessToken) return;
      // EventSource cannot send an Authorization header, so the token goes in
      // the URL; the api accepts a query token on this one route only.
      stream = new EventSource(api.servers.streamUrl(auth.accessToken));
      stream.onmessage = (message: MessageEvent<string>) => {
        this.applyStatusEvent(JSON.parse(message.data) as ServerStatusEvent);
      };
      stream.onerror = () => {
        // On a network blip EventSource reconnects by itself (CONNECTING).
        // A 401 from an expired token closes it for good: refresh and reopen.
        if (stream?.readyState !== EventSource.CLOSED) return;
        this.disconnectStream();
        void auth.refresh().then((token) => {
          if (token) this.connectStream();
        });
      };
    },

    disconnectStream(): void {
      stream?.close();
      stream = null;
    },
  },
});
