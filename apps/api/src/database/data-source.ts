// DataSource для TypeORM CLI: `pnpm migration:run` указывает на собранный
// dist/database/data-source.js. CLI нужен default export; работающий api этот
// файл не использует (TypeOrmModule создаёт своё подключение).
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { typeormOptions } from './typeorm-options';

export default new DataSource({
  ...typeormOptions,
  // Только собранные .js: миграции всегда запускаются из dist, и в Docker, и локально.
  migrations: [join(__dirname, 'migrations', '*.js')],
});
