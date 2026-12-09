// Pinia store (options style) для серверов клиента: постраничный список,
// команды (order/start/stop/delete) и живые обновления статусов через SSE.
// Views только читают state и вызывают actions; каждый HTTP-вызов идёт через
// общий api-client в ../api.ts, поэтому store не содержит URL и заголовков.
import type { CreateServerRequest, Server, ServerStatusEvent } from '@minicloud/api-client';
import { defineStore } from 'pinia';
import { api } from '../api';
import { useAuthStore } from './auth';

// Хранится вне state: EventSource — это браузерный дескриптор, а не данные для
// рендера, и Vue не должен оборачивать его в реактивный прокси.
let stream: EventSource | null = null;

export const useServersStore = defineStore('servers', {
  state: () => ({
    items: [] as Server[],
    page: 1,
    limit: 10,
    total: 0,
    loading: false,
    /** Последнее SSE-событие; ServerView следит за ним, чтобы перезагрузить историю сервера. */
    lastEvent: null as ServerStatusEvent | null,
  }),

  getters: {
    pageCount: (state) => Math.max(1, Math.ceil(state.total / state.limit)),
  },

  actions: {
    // Vue/Pinia: список загружается в браузере после монтирования и живёт в
    // этом store, который обновляется вручную (load) и патчится из SSE. Nuxt
    // (apps/site) загружает данные на сервере через useAsyncData и отдаёт готовый
    // HTML; React (apps/support) отдаёт загрузку, кэширование и повторные запросы
    // кэшу TanStack Query.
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

    /** Ключом идемпотентности владеет вызывающий код, и повторная отправка его переиспользует. */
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
     * Открывает живой поток статусов. Путь одного обновления: worker -> RabbitMQ
     * (minicloud.events) -> RabbitService в api -> GET /servers/stream (SSE)
     * -> этот EventSource -> applyStatusEvent -> перерисовка всех views.
     */
    connectStream(): void {
      const auth = useAuthStore();
      if (stream || !auth.accessToken) return;
      // EventSource не умеет отправлять заголовок Authorization, поэтому токен
      // передаётся в URL; api принимает токен из query только на этом маршруте.
      stream = new EventSource(api.servers.streamUrl(auth.accessToken));
      stream.onmessage = (message: MessageEvent<string>) => {
        this.applyStatusEvent(JSON.parse(message.data) as ServerStatusEvent);
      };
      stream.onerror = () => {
        // При кратком сбое сети EventSource переподключается сам (CONNECTING).
        // 401 из-за истёкшего токена закрывает его насовсем: делаем refresh и
        // открываем заново.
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
