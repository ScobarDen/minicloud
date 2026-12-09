// Индекс под список серверов клиента: WHERE owner_id = ? ... ORDER BY created_at DESC.
// Раньше запрос шёл по префиксу uq_servers_owner_idempotency и сортировал через
// filesort; с (owner_id, created_at) MySQL читает строки сразу в нужном порядке.
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ServersOwnerCreatedIndex1733650000001 implements MigrationInterface {
  name = 'ServersOwnerCreatedIndex1733650000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE INDEX idx_servers_owner_created ON servers (owner_id, created_at)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_servers_owner_created ON servers');
  }
}
