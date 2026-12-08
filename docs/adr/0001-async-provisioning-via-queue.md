# ADR-0001: Provision servers asynchronously through a message queue

- Status: accepted
- Date: 2026-12-08

## Context

Creating a server takes seconds in MiniCloud's simulation and minutes in a
real cloud. It can fail and must be retried. If `POST /servers` did the work
inside the HTTP request:

- the request would hang for the whole duration and hit client, proxy and
  load balancer timeouts;
- a client retry after a timeout would start a second creation;
- an api restart would lose work in progress;
- the api's capacity would be tied to the slowest operation.

## Decision

`POST /api/v1/servers` only records the intent and hands the work over:

1. In one MySQL transaction: insert the `servers` row with status `pending`
   and its first `server_events` row.
2. After commit, publish `server.provision` to RabbitMQ.
3. Answer `202 Accepted` with the pending server.

A separate worker (ADR-0003) consumes the command, performs the steps and
reports progress back through `server.status` events (ADR-0007).

Duplicate orders are prevented with an `Idempotency-Key` header, backed by a
unique index `(owner_id, idempotency_key)`; the database, not application
code, is the final judge in a race.

## Consequences

- Fast, predictable HTTP responses; the client follows progress via SSE.
- Work survives restarts: messages are persistent, queues durable.
- Retries and failure handling live in one place (the worker).
- The UI must handle intermediate statuses; a state machine
  (`packages/contracts/src/server-status.ts`) keeps them consistent.
- **Known gap:** the DB commit and the publish are two separate operations.
  If the process dies between them, the server stays `pending` forever. The
  standard fix is the _transactional outbox_ (write the message into an
  `outbox` table in the same transaction, a relay publishes it). We left it
  out to keep the code short; it is the first thing to add for production.
