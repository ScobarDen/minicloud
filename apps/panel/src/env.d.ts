// Ambient types of the panel: Vite's import.meta/asset types and the custom
// route meta flag the router guard in router.ts reads.
/// <reference types="vite/client" />
import 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    /** Route is reachable without logging in. */
    public?: boolean;
  }
}
