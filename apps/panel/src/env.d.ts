// Глобальные типы панели: типы import.meta и ассетов от Vite, а также
// собственный флаг meta маршрута, который читает guard роутера в router.ts.
/// <reference types="vite/client" />
import 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    /** Маршрут доступен без входа в систему. */
    public?: boolean;
  }
}
