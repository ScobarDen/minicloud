# ADR-0004: Manage the schema with TypeORM migrations, never `synchronize`

- Status: accepted
- Date: 2026-12-08

## Context

TypeORM can create and alter tables on startup from entity metadata
(`synchronize: true`). It is convenient on day one and dangerous afterwards:

- renaming a property looks like "drop column + add column": data is lost;
- the change happens on whatever database the app connects to, unreviewed;
- two services (api and worker) with slightly different entities over the
  same table would fight over the schema;
- there is no record of what changed when, and no way back.

## Decision

- `synchronize: false` everywhere (`apps/api/src/database/typeorm-options.ts`,
  `apps/worker/src/worker.module.ts`).
- Schema changes are migrations in `apps/api/src/database/migrations`, plain
  SQL in `up()` and its exact inverse in `down()`. They can be drafted with
  `typeorm migration:generate` and then reviewed like code.
- Migrations run in a dedicated one-shot compose service `migrate` before
  the api and worker start (`depends_on: condition: service_completed_successfully`).
  The api never alters the schema at runtime.
- Applied migrations are tracked by TypeORM in the `migrations` table, so
  each runs exactly once.

## Consequences

- Schema changes are reviewed, versioned and reproducible on every machine.
- Running several api replicas is safe: none of them races to migrate.
- Developers must write a migration for every entity change; the entity and
  the migration must agree (the e2e path through Docker catches mismatches).
- Seed data runs in the same job right after migrations and is idempotent.
