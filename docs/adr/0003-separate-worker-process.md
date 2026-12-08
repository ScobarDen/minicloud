# ADR-0003: Run provisioning in a separate worker process

- Status: accepted
- Date: 2026-12-08

## Context

Command handling could run inside the api process (a consumer next to the
controllers) or in its own process.

## Decision

`apps/worker` is a separate NestJS _standalone application_
(`NestFactory.createApplicationContext`): Nest DI and lifecycle hooks, no
HTTP server. It shares the MySQL database with the api but owns no schema:
migrations live in the api; the worker maps only the columns it touches
(`apps/worker/src/entities`).

## Why

- **Different scaling.** HTTP load and provisioning load grow independently.
  Ten workers and two api instances is a valid setup.
- **Failure isolation.** A stuck or crashing provisioning step does not take
  the HTTP API down, and an api deploy does not interrupt provisioning.
- **Different resources.** Real provisioning would need credentials for the
  hypervisor; only the worker should hold them.
- **Clear boundary.** The only contract between api and worker is the message
  format in `packages/contracts/src/messaging.ts` plus the shared tables.

## Consequences

- Two deployables instead of one.
- Shared database = coupling on the schema. Acceptable at this size; the
  alternative (worker owns its own store and reports everything via events)
  is the next step if teams split.
- The worker needs the same DB credentials; in production it should get a
  user with UPDATE rights on `servers` and INSERT on `server_events` only.
