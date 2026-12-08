// DataSource for the TypeORM CLI: `pnpm migration:run` points at the compiled
// dist/database/data-source.js. The CLI needs a default export; the running
// api does not use this file (TypeOrmModule builds its own connection).
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { typeormOptions } from './typeorm-options';

export default new DataSource({
  ...typeormOptions,
  // Only compiled .js: migrations always run from dist, in Docker and locally.
  migrations: [join(__dirname, 'migrations', '*.js')],
});
