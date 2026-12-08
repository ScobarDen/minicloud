// Connection options shared by the running api (AppModule) and the TypeORM
// CLI data source used for migrations and the seed script, so both always
// talk to the same database with the same entities.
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
  // Never let TypeORM change the schema on startup; migrations do that.
  synchronize: false,
  // Store and read DATETIME as UTC so createdAt means the same on every machine.
  timezone: 'Z',
  extra: {
    // MySQL 8 authenticates with caching_sha2_password, which on a non-TLS
    // connection needs the server's RSA key. Fetching it unauthenticated is
    // acceptable inside the private compose network of a sandbox; in
    // production connect over TLS (`ssl` option) instead.
    allowPublicKeyRetrieval: true,
  },
};
