// Первая миграция: создаёт все четыре таблицы. Применяется одноразовым
// сервисом `migrate` в docker-compose.yml (pnpm migration:run) до старта api.
// Почему SQL написан вручную, а не `synchronize: true`: см.
// docs/adr/0004-typeorm-migrations.md. Коротко: synchronize молча меняет живую
// схему (и может удалить колонки); миграция проходит ревью, версионируется
// и применяется ровно один раз, что фиксируется в таблице `migrations`.
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitSchema1733650000000 implements MigrationInterface {
  name = 'InitSchema1733650000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE plans (
        id varchar(32) NOT NULL,
        name varchar(64) NOT NULL,
        cpu int NOT NULL,
        ram_gb int NOT NULL,
        disk_gb int NOT NULL,
        price_monthly int NOT NULL,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB
    `);

    await queryRunner.query(`
      CREATE TABLE users (
        id varchar(36) NOT NULL,
        email varchar(255) NOT NULL,
        password_hash varchar(100) NOT NULL,
        role varchar(16) NOT NULL DEFAULT 'customer',
        created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id),
        UNIQUE KEY uq_users_email (email)
      ) ENGINE=InnoDB
    `);

    // MySQL допускает много NULL в UNIQUE-индексе, поэтому заказы без
    // Idempotency-Key никогда не конфликтуют, а повторные ключи одного
    // владельца — конфликтуют.
    await queryRunner.query(`
      CREATE TABLE servers (
        id varchar(36) NOT NULL,
        owner_id varchar(36) NOT NULL,
        plan_id varchar(32) NOT NULL,
        name varchar(64) NOT NULL,
        status varchar(16) NOT NULL,
        ip varchar(45) NULL,
        idempotency_key varchar(128) NULL,
        created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id),
        UNIQUE KEY uq_servers_owner_idempotency (owner_id, idempotency_key),
        KEY idx_servers_status (status),
        KEY idx_servers_created (created_at),
        CONSTRAINT fk_servers_owner FOREIGN KEY (owner_id) REFERENCES users (id),
        CONSTRAINT fk_servers_plan FOREIGN KEY (plan_id) REFERENCES plans (id)
      ) ENGINE=InnoDB
    `);

    await queryRunner.query(`
      CREATE TABLE server_events (
        id varchar(36) NOT NULL,
        server_id varchar(36) NOT NULL,
        from_status varchar(16) NULL,
        to_status varchar(16) NOT NULL,
        actor varchar(64) NOT NULL,
        created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id),
        KEY idx_server_events_server (server_id, created_at),
        CONSTRAINT fk_server_events_server FOREIGN KEY (server_id) REFERENCES servers (id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);
  }

  // down() должен точно откатывать up(), в обратном порядке из-за внешних ключей.
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE server_events');
    await queryRunner.query('DROP TABLE servers');
    await queryRunner.query('DROP TABLE users');
    await queryRunner.query('DROP TABLE plans');
  }
}
