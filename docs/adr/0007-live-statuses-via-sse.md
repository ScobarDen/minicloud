# ADR-0007: Deliver live status updates with Server-Sent Events

- Status: accepted
- Date: 2026-12-08

## Context

The panel must show `pending → provisioning → running` without reloading.
Options: polling, WebSockets, Server-Sent Events.

## Decision

SSE at `GET /api/v1/servers/stream`, fed from RabbitMQ:

```
worker ── server.status ──▶ minicloud.events (fanout)
   ──▶ exclusive queue of api instance N ──▶ RabbitService.statusEvents$ (RxJS Subject)
   ──▶ ServersController.stream(): filter by owner (support sees all)
   ──▶ "data: {...}\n\n" over a long HTTP response
   ──▶ EventSource in the panel ──▶ Pinia servers.applyStatusEvent()
```

The api also publishes its own transitions (pending, stopping, ...) to the
same exchange, so every tab and every api instance sees them too.

## Why SSE

- Traffic is one-way (server → browser); WebSockets' two-way channel is
  unused complexity.
- Plain HTTP: works through nginx and the Vite proxy with
  `proxy_buffering off`, no upgrade handshake.
- `EventSource` reconnects automatically.
- Nest supports it natively with `@Sse()` returning an Observable.

Polling would also work, with a delay up to the poll interval and wasted
requests when nothing changes. The support console does use polling on a
single server page; it is simpler there and only one user watches it.

## Trade-off: the token is in the URL

`EventSource` cannot set an `Authorization` header. The JWT guard therefore
accepts `?access_token=` **only** on routes marked `@AllowQueryToken()` (just
this one). Tokens in URLs can end up in access logs; the access token is
short-lived (15 min) to limit that. Alternatives: a cookie-based session for
the stream, or a one-time stream ticket from a separate endpoint.

## Consequences

- One open HTTP connection per browser tab.
- The stream carries only events after connect; the page loads the current
  state via REST first, then applies events on top.
- After the access token expires the stream closes; the panel refreshes the
  token and reopens it.
