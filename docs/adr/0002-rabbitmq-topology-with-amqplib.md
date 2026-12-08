# ADR-0002: RabbitMQ topology with plain amqplib, delayed retries and a DLQ

- Status: accepted
- Date: 2026-12-08

## Context

We need commands from api to worker, events from worker to every api
instance, delayed retries and a dead-letter queue. Two options in NestJS:

1. `@nestjs/microservices` with the RMQ transport: little code, but it
   declares one queue per microservice, hides exchanges, and its retry/DLQ
   story requires workarounds.
2. `amqplib` directly: more code, but every exchange, queue argument, ack and
   nack is visible.

MiniCloud is a learning project; seeing the mechanics is the point.

## Decision

Use `amqplib`, declare the topology explicitly (`apps/worker/src/rabbit/rabbit.service.ts`):

```
api ──server.provision|start|stop|delete──▶ minicloud.commands (direct)
                                              │
                                              ▼
                              worker.server-commands (DLX = minicloud.dlx)
                                │ fail, attempt < 3: publish copy with x-attempt+1
                                │   ──▶ minicloud.retry (fanout)
                                │         ──▶ worker.server-commands.retry
                                │               (TTL 5 s, DLX = minicloud.commands)
                                │               └─ expires ─▶ back to main queue
                                │ fail, attempt = 3: nack(requeue=false)
                                ▼
                         minicloud.dlx (fanout) ──▶ worker.server-commands.dlq

worker ──server.status──▶ minicloud.events (fanout) ──▶ one exclusive queue per api instance
```

Rules:

- **Manual acknowledgements.** A message is acked only after the handler has
  committed its DB changes. A crash before that means redelivery, so
  handlers are idempotent (compare-and-set on status).
- **Retry through a TTL queue**, not `nack(requeue=true)`: requeue returns the
  message instantly (busy loop) and has no attempt counter. The TTL queue
  gives a delay with only built-in features, no delayed-message plugin.
- **Publish retry copy, then ack** the original: a crash in between yields a
  duplicate (absorbed by idempotency) instead of a lost command.
- **Poison messages** (unparseable JSON) go straight to the DLQ.
- **prefetch = 5** caps unacked messages per worker, so a backlog spreads over
  several workers instead of piling into one.
- **Events use a fanout exchange with server-named exclusive queues**, so
  every api instance gets every event for its own SSE clients. Events are
  consumed with `noAck`: a lost notification only delays a UI update.

## Consequences

- Everything is observable in the management UI (http://localhost:15672).
- Queue arguments are immutable: changing `RETRY_DELAY_MS` needs the retry
  queue deleted first (declaring it with other arguments fails with
  `PRECONDITION_FAILED`).
- More code than the Nest transport; acceptable for clarity.
