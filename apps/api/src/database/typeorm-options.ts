// Опции подключения, общие для работающего api (AppModule) и data source
// TypeORM CLI, который используется для миграций и seed-скрипта, — так оба
// всегда ходят в одну и ту же базу с одними и теми же сущностями.
import type { DataSourceOptions } from 'typeorm';
import { config } from '../config';
import { PlanEntity } from '../plans/entities/plan.entity';
import { ServerEventEntity } from '../servers/entities/server-event.entity';
import { ServerEntity } from '../servers/entities/server.entity';
import { UserEntity } from '../users/entities/user.entity';

export const typeormOptions: DataSourceOptions = {
  type: 'mysql',
  ...config.db,
  entities: [PlanEntity, UserEntity, ServerEntity, ServerEventEntity],
  // Никогда не давать TypeORM менять схему при старте; это делают миграции.
  synchronize: false,
  // Хранить и читать DATETIME в UTC, чтобы createdAt значил одно и то же на любой машине.
  timezone: 'Z',
  extra: {
    // MySQL 8 аутентифицирует через caching_sha2_password, которому на
    // соединении без TLS нужен RSA-ключ сервера. Получать его без
    // аутентификации допустимо внутри приватной compose-сети песочницы;
    // в проде вместо этого подключайтесь по TLS (опция `ssl`).
    allowPublicKeyRetrieval: true,
  },
};
