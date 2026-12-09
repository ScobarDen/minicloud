# TypeORM

В вакансии отдельной строкой: «умение работать с ORM (TypeORM)». Спросят, как описать сущность и связи, чем `save` отличается от `update`, как сделать транзакцию, почему `synchronize: true` нельзя в проде, как поймать N+1 и какие грабли у TypeORM с MySQL. Весь слой данных MiniCloud написан на TypeORM 0.3 — примеры отсюда.

## Как устроено: DataSource, сущности, репозитории

**ORM (Object-Relational Mapping)** сопоставляет классы TypeScript с таблицами, а объекты — со строками. TypeORM поддерживает MySQL, PostgreSQL, SQLite, MSSQL и др.; под капотом для MySQL — драйвер `mysql2`.

- **DataSource** — подключение (пул соединений) + метаданные всех сущностей. Раньше назывался `Connection`.
- **Entity** — класс с декораторами, описывающий таблицу.
- **Repository** — объект для работы с одной сущностью: `find`, `save`, `update`...
- **EntityManager** — то же, но для любых сущностей: `manager.save(ServerEntity, ...)`. Внутри транзакции работаешь именно с ним.
- **QueryBuilder** — построитель SQL, когда опций `find` мало.

```ts
// apps/api/src/database/typeorm-options.ts (сокращено)
export const typeormOptions: DataSourceOptions = {
  type: 'mysql',
  ...config.db,
  entities: [PlanEntity, UserEntity, ServerEntity, ServerEventEntity],
  synchronize: false,
  timezone: 'Z',
  extra: { allowPublicKeyRetrieval: true },
};

// apps/api/src/database/data-source.ts — для CLI миграций и seed
export default new DataSource({
  ...typeormOptions,
  migrations: [join(__dirname, 'migrations', '*.js')],
});
```

Одни и те же опции использует и работающий api (`TypeOrmModule.forRoot(typeormOptions)` в `AppModule`), и CLI — поэтому оба ходят в одну базу с одними сущностями.

### Интеграция с NestJS

```ts
// корневой модуль: одно подключение на приложение
TypeOrmModule.forRoot(typeormOptions);

// фичемодуль: какие репозитории доступны для внедрения
@Module({ imports: [TypeOrmModule.forFeature([ServerEntity, ServerEventEntity])] })
export class ServersModule {}

// сервис
@Injectable()
export class ServersService {
  constructor(
    @InjectRepository(ServerEntity) private readonly servers: Repository<ServerEntity>,
    private readonly dataSource: DataSource, // для транзакций
  ) {}
}
```

## Сущности и декораторы

```ts
// apps/api/src/servers/entities/server.entity.ts
@Entity('servers')
export class ServerEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'owner_id', type: 'varchar', length: 36 })
  ownerId: string;

  @ManyToOne(() => UserEntity, (user) => user.servers)
  @JoinColumn({ name: 'owner_id' })
  owner: UserEntity;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ip: string | null;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 128, nullable: true })
  idempotencyKey: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 3 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 3 })
  updatedAt: Date;

  @OneToMany('ServerEventEntity', (event: ServerEventEntity) => event.server)
  events: ServerEventEntity[];
}
```

| Декоратор                                | Что делает              | Нюанс                                                                                                                  |
| ---------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `@Entity('servers')`                     | Класс ↔ таблица         | Без имени возьмёт имя класса по naming strategy                                                                        |
| `@PrimaryGeneratedColumn('uuid')`        | PK, генерируется        | В MySQL нет встроенной генерации UUID-дефолта — TypeORM генерирует UUID v4 **в приложении** перед INSERT               |
| `@PrimaryGeneratedColumn()`              | `AUTO_INCREMENT`        | Значение известно только после INSERT                                                                                  |
| `@PrimaryColumn()`                       | PK, который задаёшь сам | `plans.id` = slug в MiniCloud                                                                                          |
| `@Column({...})`                         | Колонка                 | Опции: `type`, `length`, `nullable`, `default`, `unique`, `name`, `select`, `precision`/`scale`, `enum`, `transformer` |
| `@CreateDateColumn`                      | Дата создания           | Заполняется автоматически при вставке                                                                                  |
| `@UpdateDateColumn`                      | Дата изменения          | TypeORM сам ставит её в `save()` и `update()`                                                                          |
| `@DeleteDateColumn`                      | Soft delete             | `softDelete()`/`restore()`, `find` сам добавляет `IS NULL`                                                             |
| `@VersionColumn`                         | Номер версии            | Увеличивается при `save()`, но **не проверяется** автоматически                                                        |
| `@Index(['ownerId', 'createdAt'])`       | Индекс                  | Для `synchronize`/`migration:generate`; на рантайм не влияет                                                           |
| `@Unique(['ownerId', 'idempotencyKey'])` | Уникальное ограничение  | То же                                                                                                                  |

::: tip Явные имена колонок
В MiniCloud у каждой колонки `name: 'owner_id'`: в MySQL snake_case, в коде camelCase. Альтернатива — `SnakeNamingStrategy` из `typeorm-naming-strategies`, но явное соответствие проще читать и грепать.
:::

### Трансформер: DECIMAL и BIGINT в числа

```ts
const decimalToNumber: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) => (value == null ? value : Number(value)),
};

@Column({ type: 'decimal', precision: 12, scale: 2, transformer: decimalToNumber })
price: number;   // осторожно: Number теряет точность на больших суммах — для денег лучше decimal.js
```

## Связи

| Декоратор                    | Связь                              | Где FK                              | Owning side?                                    |
| ---------------------------- | ---------------------------------- | ----------------------------------- | ----------------------------------------------- |
| `@ManyToOne`                 | Много серверов → один пользователь | В этой таблице (`servers.owner_id`) | Всегда да                                       |
| `@OneToMany`                 | Один пользователь → много серверов | В другой таблице                    | Нет (inverse side), требует парный `@ManyToOne` |
| `@OneToOne` + `@JoinColumn`  | 1:1                                | На стороне с `@JoinColumn`          | Сторона с `@JoinColumn`                         |
| `@ManyToMany` + `@JoinTable` | M:N                                | В junction-таблице                  | Сторона с `@JoinTable`                          |

- **Owning side (сторона-владелец)** — та, где физически лежит FK. Только её изменения TypeORM записывает в FK.
- `@JoinColumn({ name: 'owner_id' })` говорит, какая колонка — FK. В MiniCloud она замаплена **дважды**: как `ownerId: string` (дешёвые `WHERE ownerId = ?` без JOIN) и как связь `owner` (для JOIN, когда нужен e-mail). Обе указывают на одну колонку.
- Цель связи строкой — `@OneToMany('ServerEntity', ...)` — убирает циклический импорт между файлами сущностей; так сделано в `plan.entity.ts` и `user.entity.ts`.
- `onDelete: 'CASCADE'` в декораторе (`ServerEventEntity.server`) описывает FK для генератора схемы. Реальное поведение определяет миграция: там тоже `ON DELETE CASCADE`.

```ts
@Entity('servers')
export class ServerEntity {
  @ManyToMany(() => TagEntity, { cascade: false })
  @JoinTable({
    name: 'server_tags',
    joinColumn: { name: 'server_id' },
    inverseJoinColumn: { name: 'tag_id' },
  })
  tags: TagEntity[];
}
```

### cascade — осторожно

`cascade: true` (или `['insert', 'update', 'remove']`) заставляет `save()` родителя сохранять/обновлять/удалять связанные объекты. Удобно для агрегата «заказ + строки заказа», опасно в остальных случаях:

- случайно загруженный и изменённый объект связи будет записан;
- `cascade: ['remove']` + `remove()` удаляет то, что ты не планировал;
- скрытые запросы, которые не видно в коде сервиса.

ORM-каскад (`cascade`) и каскад базы (`onDelete: 'CASCADE'`) — разные вещи: первый делает запросы из приложения, второй — FK внутри MySQL.

### eager vs lazy — почему eager зло

- **`eager: true`** — связь грузится **всегда** при `find*`. Каждый `find` тянет JOIN, даже когда связь не нужна; eager на eager — каскад JOIN-ов. Причём в QueryBuilder eager не работает, и поведение становится разным в зависимости от API.
- **lazy** — свойство типа `Promise` (`owner: Promise<UserEntity>`), запрос при первом `await server.owner`. Скрытые запросы в неожиданных местах → классический N+1.
- **По умолчанию (ни то, ни другое)** — связь не загружена, свойство `undefined`. Явно просишь через `relations` или `leftJoinAndSelect`. Это правильный дефолт: каждый запрос видно в коде. Так в MiniCloud.

## Repository API

```ts
// find с опциями
const [items, total] = await this.servers.findAndCount({
  where: user.role === 'support' ? {} : { ownerId: user.sub, status: Not('deleted') },
  order: { createdAt: 'DESC' },
  skip: skipOf(query),
  take: query.limit,
});

await repo.findOneBy({ id }); // одна строка или null
await repo.findOneByOrFail({ ownerId, idempotencyKey }); // или EntityNotFoundError
await repo.find({
  where: [{ status: 'failed' }, { status: 'pending' }], // массив = OR
  relations: { owner: true, plan: true }, // LEFT JOIN
  select: { id: true, name: true, owner: { email: true } },
});
await repo.existsBy({ email }); // SELECT 1 ... LIMIT 1
await repo.countBy({ status: 'running' });
```

Операторы из `typeorm`: `Not`, `In`, `Like`, `ILike` (только Postgres), `IsNull`, `MoreThan`, `LessThanOrEqual`, `Between`, `Raw`.

`findAndCount` — **два запроса**: `SELECT ... LIMIT/OFFSET` и `SELECT COUNT(DISTINCT id)`. С `relations` 1:N и `take` TypeORM сначала выбирает id нужной страницы отдельным запросом, иначе LIMIT резал бы JOIN-строки, а не сущности.

::: danger undefined в where
`findOneBy({ id: undefined })` — TypeORM **выбрасывает** условие с `undefined` и вернёт **первую попавшуюся строку**. `find({ where: { ownerId: undefined } })` вернёт всё. Валидируй входные данные; для поиска NULL используй `IsNull()`, а не `null`.
:::

### save vs insert vs update vs upsert

| Метод                                 | SQL                                                                 | Хуки (`@BeforeInsert`...) | Подводные камни                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `save(entity)`                        | Если есть PK — **SELECT**, потом INSERT или UPDATE изменённых полей | Да                        | Лишний SELECT; upsert-семантика неявно; каскады; после INSERT может дочитать сгенерированные колонки ещё одним SELECT; массив — по одному |
| `insert(partial)`                     | Один INSERT (можно массив — bulk)                                   | Нет                       | Дубль ключа → ошибка; не грузит сущность целиком                                                                                          |
| `update(criteria, partial)`           | Один `UPDATE ... WHERE criteria`                                    | Нет                       | Не проверяет существование; возвращает `UpdateResult.affected`; `@UpdateDateColumn` выставит                                              |
| `upsert(partial, ['id'])`             | `INSERT ... ON DUPLICATE KEY UPDATE`                                | Нет                       | Конфликт по любому UNIQUE в MySQL, не только по указанным колонкам                                                                        |
| `delete(criteria)` / `remove(entity)` | `DELETE` / SELECT + DELETE с каскадами                              | `remove` — да             | `delete({})` с пустым условием — ошибка, хорошо                                                                                           |

```ts
// MiniCloud, compare-and-set: именно update(), не save()
const result = await manager.update(ServerEntity, { id: server.id, status: from }, { status: to });
if (!result.affected)
  throw new ConflictException('Server status changed meanwhile, reload and try again');
```

С `save()` так нельзя: он сделает UPDATE только по PK и перезапишет статус, даже если его успели поменять, — это lost update. Плюс лишний SELECT. Правило: **`save` — для создания и простых правок агрегата, `update` с условием — для конкурентных изменений.**

`create()` ничего не пишет в базу — только создаёт экземпляр сущности из объекта (`manager.create(ServerEntity, {...})`), чтобы сработали дефолты и хуки при последующем `save`.

## QueryBuilder

Когда `find` не хватает: агрегаты, сложные JOIN-условия, подзапросы, `OR` между таблицами.

```ts
// apps/api/src/support/support.service.ts
const qb = this.servers
  .createQueryBuilder('server')
  .innerJoin('server.owner', 'owner') // JOIN без выборки колонок владельца
  .orderBy('server.createdAt', 'DESC') // имена свойств, не колонок
  .skip(skipOf(query))
  .take(query.limit);

if (query.q) {
  qb.andWhere('(server.name LIKE :q OR server.id = :exact OR owner.email LIKE :q)', {
    q: `%${query.q}%`,
    exact: query.q,
  });
}
if (query.status) qb.andWhere('server.status = :status', { status: query.status });
return qb.getManyAndCount();
```

```ts
// отчёт: агрегат и сырые строки
const rows = await this.servers
  .createQueryBuilder('server')
  .innerJoin('server.plan', 'plan')
  .select('plan.id', 'planId')
  .addSelect('plan.name', 'planName')
  .addSelect('server.status', 'status')
  .addSelect('COUNT(*)', 'count')
  .groupBy('plan.id')
  .addGroupBy('plan.name')
  .addGroupBy('server.status')
  .getRawMany<{ planId: string; planName: string; status: ServerStatus; count: string }>();
return rows.map((row) => ({ ...row, count: Number(row.count) })); // COUNT(*) приходит строкой
```

| Метод                          | Возвращает                                           |
| ------------------------------ | ---------------------------------------------------- |
| `getMany()` / `getOne()`       | Сущности (маппинг в классы, связи из `...AndSelect`) |
| `getManyAndCount()`            | `[entities, total]`                                  |
| `getRawMany()` / `getRawOne()` | Сырые строки драйвера с алиасами — для агрегатов     |
| `getCount()`                   | Число                                                |
| `getExists()`                  | boolean                                              |
| `execute()`                    | Для `update()`/`delete()`/`insert()` билдеров        |

- `innerJoin` / `leftJoin` — только для условий; `innerJoinAndSelect` / `leftJoinAndSelect` — ещё и загрузить связь в сущность.
- **Параметры только через `:name`** — драйвер экранирует их. `IN`: `where('server.id IN (:...ids)', { ids })`. Конкатенация пользовательского ввода в строку условия = SQL-инъекция.
- `skip/take` vs `offset/limit`: с JOIN-ами на 1:N используй `skip/take` — TypeORM корректно пагинирует сущности; `limit` режет сырые строки.
- `where()` затирает предыдущие условия — дальше `andWhere()`/`orWhere()`. Скобки при `OR` расставляй сам или через `new Brackets(...)`.

```ts
// подзапрос: пользователи без серверов
const users = await dataSource
  .getRepository(UserEntity)
  .createQueryBuilder('u')
  .where((qb) => {
    const sub = qb
      .subQuery()
      .select('1')
      .from(ServerEntity, 's')
      .where('s.ownerId = u.id')
      .getQuery();
    return `NOT EXISTS ${sub}`;
  })
  .getMany();

// select: false колонка, которую нужно явно добавить (как в UsersService)
const user = await this.users
  .createQueryBuilder('user')
  .addSelect('user.passwordHash')
  .where('user.email = :email', { email })
  .getOne();
```

## Active Record vs Data Mapper

|              | Active Record                                                                        | Data Mapper                                              |
| ------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| Как выглядит | `class User extends BaseEntity`, `await User.findOneBy({ id })`, `await user.save()` | Сущность — просто класс, работа через `Repository<User>` |
| Плюсы        | Меньше кода, быстрый старт                                                           | Сущность не знает о базе, легко мокать репозиторий, DI   |
| Минусы       | Статические методы → сложно тестировать и подменять, сущность «толстеет»             | Больше церемоний                                         |
| Где          | Небольшие приложения, скрипты                                                        | NestJS, крупные проекты                                  |

MiniCloud использует **Data Mapper**: сущности — только маппинг, репозитории внедряются через `@InjectRepository`, в unit-тестах подменяются. Это естественный путь для NestJS. Сущности не уходят наружу: [`mappers.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/mappers.ts) превращает их в контракты API (без хеша пароля, связей и `Date`).

## Транзакции

### dataSource.transaction

```ts
server = await this.dataSource.transaction(async (manager) => {
  const created = await manager.save(manager.create(ServerEntity, { /* ... */ status: 'pending' }));
  await manager.save(
    manager.create(ServerEventEntity, {
      serverId: created.id,
      fromStatus: null,
      toStatus: 'pending',
      actor,
    }),
  );
  return created;
});
```

- TypeORM берёт соединение из пула, делает `START TRANSACTION`, вызывает колбэк, затем `COMMIT`. Исключение в колбэке → `ROLLBACK` и проброс ошибки.
- Уровень изоляции: `dataSource.transaction('SERIALIZABLE', async (manager) => ...)`. По умолчанию — дефолт базы (REPEATABLE READ в MySQL).
- Вложенный `manager.transaction()` внутри — savepoint.

### Почему внутри транзакции нельзя внедрённый репозиторий

```ts
await this.dataSource.transaction(async (manager) => {
  await manager.update(ServerEntity, { id }, { status: 'stopping' });
  await this.events.save({/* ... */}); // ОШИБКА: this.events работает через другое соединение пула
});
```

Транзакция привязана к **одному соединению**. Внедрённый `this.events` возьмёт **другое** соединение из пула, и его запрос:

- выполнится **вне** транзакции — не откатится при ROLLBACK;
- не увидит незакоммиченные изменения транзакции;
- может **заблокироваться на собственной транзакции** (ждёт блокировку строки, которую держит транзакция, а транзакция ждёт этот запрос) — до `innodb_lock_wait_timeout`.

Правильно: `manager.save(...)`, `manager.update(...)` или `manager.getRepository(ServerEventEntity)`. В MiniCloud внутри всех транзакций — только `manager`. Если транзакцию нужно протянуть через несколько сервисов — передавать `manager` параметром или использовать CLS-библиотеку (`typeorm-transactional`), которая подставляет менеджер текущей транзакции автоматически.

### QueryRunner вручную

```ts
const qr = this.dataSource.createQueryRunner();
await qr.connect();
await qr.startTransaction('READ COMMITTED');
try {
  await qr.manager.update(ServerEntity, { id, status: 'running' }, { status: 'stopping' });
  await qr.manager.insert(ServerEventEntity, {
    serverId: id,
    fromStatus: 'running',
    toStatus: 'stopping',
    actor,
  });
  await qr.commitTransaction();
} catch (e) {
  await qr.rollbackTransaction();
  throw e;
} finally {
  await qr.release(); // без этого соединение не вернётся в пул — утечка
}
```

Нужен, когда транзакцию нужно контролировать вручную (условный коммит, несколько фаз, `SELECT ... FOR UPDATE` через `qr.manager` с `lock`). В остальных случаях `dataSource.transaction` короче и не даёт забыть `release`.

### Блокировки в find

```ts
await manager.findOne(ServerEntity, { where: { id }, lock: { mode: 'pessimistic_write' } }); // FOR UPDATE
await manager.findOne(ServerEntity, { where: { id }, lock: { mode: 'pessimistic_read' } }); // FOR SHARE
await manager.findOne(ServerEntity, { where: { id }, lock: { mode: 'optimistic', version: 7 } }); // проверка @VersionColumn
await manager
  .createQueryBuilder(OutboxEntity, 'o')
  .setLock('pessimistic_write')
  .setOnLocked('skip_locked')
  .getMany();
```

Подробно про блокировки — в [Транзакциях](/data/transactions).

## Миграции

```bash
# пустой файл миграции — пишешь SQL руками
npx typeorm migration:create src/database/migrations/AddServerRegion

# черновик из разницы «сущности vs текущая база»
npx typeorm migration:generate -d dist/database/data-source.js src/database/migrations/AddServerRegion

npx typeorm migration:run -d dist/database/data-source.js     # применить все неприменённые
npx typeorm migration:revert -d dist/database/data-source.js  # откатить последнюю (down)
npx typeorm migration:show -d dist/database/data-source.js    # что применено
```

```ts
export class AddServerRegion1733900000000 implements MigrationInterface {
  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`ALTER TABLE servers ADD COLUMN region varchar(16) NULL`);
    await qr.query(`CREATE INDEX idx_servers_owner_created ON servers (owner_id, created_at)`);
  }
  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP INDEX idx_servers_owner_created ON servers`);
    await qr.query(`ALTER TABLE servers DROP COLUMN region`);
  }
}
```

- **`generate`** сравнивает метаданные сущностей с реальной схемой и пишет черновик. Его **обязательно ревьюят**: переименование свойства выглядит как DROP + ADD колонки (потеря данных), а индексы, которые есть в базе, но не описаны в сущностях через `@Index`, генератор может предложить удалить.
- **`create`** — пустой шаблон, SQL пишешь сам. Так сделаны обе миграции MiniCloud: `InitSchema` и [1733650000001-ServersOwnerCreatedIndex.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/migrations/1733650000001-ServersOwnerCreatedIndex.ts) — тот самый `idx_servers_owner_created` из примера выше, отдельной миграцией без колонки `region`.
- Применённые миграции TypeORM записывает в таблицу `migrations` — каждая выполняется ровно один раз.
- `down()` — точная противоположность `up()` в обратном порядке. Помни: в MySQL DDL не транзакционен, упавшая на середине миграция оставит схему в промежуточном состоянии — миграции делают маленькими.

### synchronize: false в проде (ADR-0004)

`synchronize: true` при старте приводит схему к сущностям. В проде нельзя:

- переименование свойства = удалить колонку + создать новую, данные потеряны;
- изменения применяются к любой базе, к которой подключилось приложение, без ревью;
- несколько реплик api одновременно бросятся менять схему;
- api и worker с разными сущностями над одной таблицей будут «воевать» за схему;
- нет истории и пути назад.

В MiniCloud ([ADR-0004](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0004-typeorm-migrations.md)) `synchronize: false` и в api, и в worker; миграции применяет **одноразовый сервис `migrate`** в `docker-compose.yml` — тот же образ api, другая команда:

```yaml
migrate:
  image: minicloud/api:latest
  command:
    [
      'sh',
      '-c',
      'node_modules/.bin/typeorm migration:run -d dist/database/data-source.js && node dist/database/seed.js',
    ]
  depends_on:
    mysql:
      condition: service_healthy
  restart: 'no'

api:
  depends_on:
    migrate:
      condition: service_completed_successfully
```

Есть опция `migrationsRun: true` (миграции при старте приложения) — MiniCloud её не использует по той же причине: с несколькими репликами они начнут мигрировать одновременно. В Kubernetes аналог `migrate` — Job или init-контейнер.

## N+1 в TypeORM

```ts
// N+1 явный: запрос в цикле
const servers = await this.servers.findBy({ ownerId });
for (const s of servers) {
  s.plan = await this.plans.findOneByOrFail({ id: s.planId });
}

// N+1 неявный: lazy-связь
// @ManyToOne(() => PlanEntity, { lazy: true }) plan: Promise<PlanEntity>;
for (const s of servers) console.log((await s.plan).name); // запрос на каждой итерации
```

Лечение:

```ts
// JOIN
await this.servers.find({ where: { ownerId }, relations: { plan: true } });

// отдельные запросы вместо JOIN (для тяжёлых 1:N, чтобы не множить строки)
await this.servers.find({
  where: { ownerId },
  relations: { events: true },
  relationLoadStrategy: 'query',
});

// батч через IN
const plans = await this.plans.findBy({ id: In([...new Set(servers.map((s) => s.planId))]) });
```

Как заметить: включить `logging: ['query']` и посмотреть на повторяющиеся `SELECT ... WHERE id = ?`. В MiniCloud N+1 нет: списки отдают `planId`/`ownerId` без загрузки связей, поиск поддержки делает один JOIN.

## Raw queries

```ts
const rows = await this.dataSource.query(
  'SELECT status, COUNT(*) AS cnt FROM servers WHERE owner_id = ? GROUP BY status',
  [ownerId],
);
// внутри транзакции — manager.query(...)
```

Для MySQL плейсхолдеры `?` (в Postgres — `$1`). Результат — сырые строки без маппинга: имена колонок как в базе, `COUNT` и `BIGINT` строками. Хорошо для сложной аналитики, оконных функций и CTE, которые неудобно строить билдером. Миграции MiniCloud целиком на `queryRunner.query()`.

## Subscribers и listeners

```ts
@Entity('users')
export class UserEntity {
  @BeforeInsert()
  normalizeEmail() {
    this.email = this.email.toLowerCase();
  }
}

@EventSubscriber()
export class ServerSubscriber implements EntitySubscriberInterface<ServerEntity> {
  listenTo() {
    return ServerEntity;
  }
  afterInsert(event: InsertEvent<ServerEntity>) {
    /* аудит */
  }
}
```

Listeners (`@BeforeInsert`, `@AfterLoad`, `@BeforeUpdate`...) и subscribers срабатывают на `save()`/`remove()`, но **не** на `update()`, `insert()`, `delete()` и QueryBuilder (частично). Поэтому критичную бизнес-логику (аудит, события) на них не вешают — пишут явно, как `ServerEventEntity` в той же транзакции в MiniCloud. В MiniCloud listeners нет: e-mail нормализует `AuthService`.

## Логирование запросов

```ts
TypeOrmModule.forRoot({
  ...typeormOptions,
  logging: ['query', 'error'], // или true / 'all'
  maxQueryExecutionTime: 500, // логировать запросы дольше 500 мс как slow
  // logger: new MyPinoTypeormLogger(),  // свой логгер, реализует интерфейс Logger
});
```

В проде `logging: 'all'` слишком шумно — обычно `['error', 'warn']` + `maxQueryExecutionTime` + трейсинг (OpenTelemetry instrumentation для mysql2).

## Типичные грабли

| Грабля                              | Что происходит                                                                                                        | Что делать                                                               |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| DATETIME и таймзоны                 | Без `timezone` драйвер берёт локальную зону Node, `createdAt` «едет»                                                  | `timezone: 'Z'` + MySQL в UTC (как в MiniCloud)                          |
| BIGINT приходит строкой             | TypeORM включает в mysql2 `supportBigNumbers` и `bigNumberStrings` — значения больше 2⁵³ не теряются, но тип `string` | Типизировать как `string` или трансформер, если значения точно маленькие |
| DECIMAL строкой                     | `"9.00"` протекает в API                                                                                              | Трансформер / int в минимальных единицах (MiniCloud — `int`)             |
| `COUNT(*)` в `getRawMany` строкой   | `count: "5"`                                                                                                          | `Number(row.count)` — так в `support.service.ts`                         |
| `select: false`                     | Колонка не приходит в `find` — `undefined`, не ошибка                                                                 | `addSelect('user.passwordHash')` там, где нужно (только логин)           |
| Связи не загружены                  | `server.owner` — `undefined`                                                                                          | `relations` / `leftJoinAndSelect`; не путать с «нет владельца»           |
| `undefined` в `where`               | Условие выброшено → чужие данные                                                                                      | Валидация входа, `IsNull()` для NULL                                     |
| `save()` вместо `update()`          | Лишний SELECT, lost update при конкуренции                                                                            | `update(criteria)` + `affected`                                          |
| Внедрённый репозиторий в транзакции | Запрос вне транзакции, самоблокировка                                                                                 | Только `manager`                                                         |
| `synchronize: true`                 | Потеря данных при переименовании                                                                                      | Миграции                                                                 |
| eager-связи                         | JOIN на каждом `find`                                                                                                 | Явные `relations`                                                        |
| `QueryRunner` без `release()`       | Пул кончается, всё висит                                                                                              | `finally { await qr.release() }`                                         |
| Сущность из ответа API              | Утекают хеши, связи, лишние поля                                                                                      | Мапперы в DTO/контракты                                                  |

## TypeORM vs альтернативы

|                     | TypeORM                                                       | Prisma                                         | MikroORM                                | Drizzle                                 | Knex                      |
| ------------------- | ------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------- | --------------------------------------- | ------------------------- |
| Подход              | Декораторы на классах, Data Mapper / Active Record            | Схема в `schema.prisma`, генерируемый клиент   | Data Mapper, Unit of Work, Identity Map | SQL-подобный TS-билдер, схема в TS      | Query builder без ORM     |
| Типобезопасность    | Средняя: `getRawMany` и строки в QueryBuilder не проверяются  | Сильная, сгенерированные типы                  | Хорошая                                 | Сильная, выводится из схемы             | Слабая                    |
| Миграции            | generate/create, ревьюить                                     | `prisma migrate`, декларативно                 | Генерация + свои                        | `drizzle-kit`                           | Ручные                    |
| Контроль над SQL    | QueryBuilder + raw                                            | Ограниченный, `$queryRaw`                      | QueryBuilder (Knex внутри)              | Почти SQL                               | Полный                    |
| Транзакции          | `transaction`, QueryRunner                                    | `$transaction`, interactive                    | Unit of Work, `em.transactional`        | `db.transaction`                        | `knex.transaction`        |
| Интеграция с NestJS | Официальный `@nestjs/typeorm`                                 | Через свой сервис                              | `@mikro-orm/nestjs`                     | Вручную                                 | Вручную                   |
| Минусы              | Грабли с `save`/`undefined`, медленное развитие, баги в краях | Свой движок запросов, сложные запросы неудобны | Порог входа                             | Молодой                                 | Нет маппинга сущностей    |
| Когда               | Nest-проекты, legacy, команда знает                           | Новые проекты, DX и типы важнее                | Сложный домен, DDD                      | Тем, кто хочет SQL с типами, serverless | Простые сервисы, миграции |

Ещё встречается Sequelize — старый Active Record ORM, в новых TS-проектах берут редко.

## В MiniCloud: две сущности servers

Таблицу `servers` маппят **два класса**:

|         | [api `ServerEntity`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/entities/server.entity.ts) | [worker `ServerEntity`](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/entities/server.entity.ts) |
| ------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Колонки | Все: id, owner, plan, name, status, ip, idempotencyKey, даты                                                          | Только `id`, `ownerId`, `status`, `ip`, `updatedAt`                                                                 |
| PK      | `@PrimaryGeneratedColumn('uuid')` — api создаёт серверы                                                               | `@PrimaryColumn` — воркер никогда не вставляет серверы                                                              |
| Связи   | `owner`, `plan`, `events`                                                                                             | Нет                                                                                                                 |
| Схема   | Владеет: миграции в `apps/api`                                                                                        | Только совместима, `synchronize: false`                                                                             |

Почему так:

- api и worker — **разные развёртываемые процессы** (ADR-0003): воркер не должен тянуть код api, его модули и зависимости.
- Воркеру нужно меньшее: прочитать статус, сделать compare-and-set статуса и IP, записать событие. Тонкий маппинг — меньше поверхность ошибок.
- Владелец схемы один — api; оба сервиса с `synchronize: false`, иначе разные сущности «воевали» бы за таблицу (прямо назван риск в ADR-0004).
- Цена: сущности должны оставаться совместимыми с миграциями. Расхождения ловит сквозной прогон через Docker. Альтернатива — общий пакет `packages/db` с сущностями: меньше дублирования, но больше связанности; для двух сервисов над одной базой это обсуждаемый компромисс. Каноничный микросервисный ответ — «у каждого сервиса своя база», а здесь сознательный shared database ради простоты.

Где ещё смотреть:

- [`servers.service.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) — `findAndCount` с `Not()`, транзакции через `dataSource.transaction`, `manager.update` + `affected`, обработка `QueryFailedError` с `ER_DUP_ENTRY`.
- [`support.service.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/support/support.service.ts) — QueryBuilder: `innerJoin`, параметры, `getManyAndCount`, агрегат через `getRawMany`.
- [`users.service.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/users/users.service.ts) — `select: false` и `addSelect`, `existsBy`, `Like`.
- [`user.entity.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/users/entities/user.entity.ts) — `select: false` у `passwordHash`.
- [`seed.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/seed.ts) — `dataSource.initialize()`/`destroy()` вне Nest, `manager.save` массивом, всё в транзакции.
- [`worker.module.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/worker.module.ts) — второе подключение TypeORM с собственными сущностями.

Не используется в проекте: `@VersionColumn`, `@Index`/`@Unique` в сущностях (индексы живут только в миграции), `@ManyToMany`, eager/lazy, listeners/subscribers, ручной `QueryRunner`, реплики.

::: tip Как рассказать
«Слой данных на TypeORM в стиле Data Mapper: сущности только маппят таблицы, наружу уходят контракты через мапперы. Схема — только миграциями, `synchronize` выключен, миграции гоняет отдельный сервис в compose. Конкурентные смены статуса — `manager.update` с условием на статус и проверкой `affected`, всё внутри `dataSource.transaction` через `manager`. У воркера своя тонкая сущность над той же таблицей — схемой владеет api.»
:::

## Вопросы на собеседовании

::: details Что такое DataSource, EntityManager и Repository?
DataSource — подключение с пулом и метаданными сущностей. EntityManager — API для любых сущностей, внутри транзакции он привязан к её соединению. Repository — тот же API, но для одной сущности. В Nest репозитории внедряются через `@InjectRepository`, DataSource — напрямую.
:::

::: details Чем save отличается от insert и update?
save при наличии PK сначала делает SELECT, потом INSERT или UPDATE изменённых полей, запускает хуки и каскады. insert — один INSERT, update — один UPDATE по условию, оба без хуков и без предварительного SELECT. Для конкурентных изменений нужен update с условием и проверкой affected, иначе lost update.
:::

::: details Как сделать транзакцию в TypeORM?
`dataSource.transaction(async (manager) => ...)` — коммит при успехе, откат при исключении; можно передать уровень изоляции. Или вручную через QueryRunner: connect, startTransaction, commit/rollback и обязательно release в finally. Внутри транзакции все запросы — только через manager.
:::

::: details Почему нельзя использовать внедрённый репозиторий внутри транзакции?
Он берёт другое соединение из пула, поэтому запрос выполняется вне транзакции: не откатится и не видит её изменений, а может и заблокироваться на её же блокировках. Нужно `manager.save` или `manager.getRepository(X)`.
:::

::: details Почему synchronize: true нельзя в проде?
Он молча меняет схему под сущности при старте: переименование свойства превращается в удаление колонки с данными, нет ревью и истории, несколько реплик мигрируют одновременно. Только миграции — версионированные, проверенные, с down.
:::

::: details Как устроены миграции в TypeORM?
Класс с up и down, применённые записываются в таблицу migrations. `migration:create` — пустой шаблон, `migration:generate` — черновик по разнице сущностей и базы, который обязательно ревьюят. Запуск — `migration:run`, откат — `migration:revert`. В MiniCloud их запускает отдельный одноразовый сервис migrate до старта api.
:::

::: details Что такое owning side?
Сторона связи, где физически лежит внешний ключ: у ManyToOne это всегда она, в OneToOne — сторона с JoinColumn, в ManyToMany — сторона с JoinTable. TypeORM записывает FK только по изменениям owning side.
:::

::: details eager или lazy?
Ни то, ни другое по умолчанию. Eager грузит связь в каждом find — лишние JOIN-ы. Lazy делает скрытый запрос при обращении к свойству — путь к N+1. Явные relations или leftJoinAndSelect там, где связь реально нужна.
:::

::: details Что такое cascade и чем опасен?
Каскад ORM: save/remove родителя сохраняет или удаляет связанные объекты. Опасен скрытыми запросами и случайными изменениями или удалениями. Это не то же самое, что ON DELETE CASCADE в базе. Оправдан для агрегата, который всегда сохраняется целиком.
:::

::: details Как избежать N+1 в TypeORM?
Не делать запросов в цикле и не использовать lazy-связи. Грузить через relations или leftJoinAndSelect, для тяжёлых 1:N — `relationLoadStrategy: 'query'` или отдельный запрос с In(ids). Ловить включённым логированием запросов.
:::

::: details Как защититься от SQL-инъекций в QueryBuilder?
Только именованные параметры `:name` и `:...ids` для IN — драйвер их экранирует. Никогда не вставлять пользовательский ввод в строку условия через шаблонные строки. В raw query — плейсхолдеры `?` и массив параметров.
:::

::: details Active Record или Data Mapper?
Active Record — сущность сама себя сохраняет, просто, но статические методы плохо тестируются. Data Mapper — сущность чистая, работа через репозиторий, легко мокать и внедрять. В NestJS и в MiniCloud — Data Mapper.
:::

::: details Почему BIGINT и DECIMAL приходят строками?
JS number — double, точно представляет целые только до 2^53, а десятичные дроби — приближённо. TypeORM по умолчанию включает в mysql2 режим строк для больших чисел, DECIMAL драйвер всегда отдаёт строкой. Решение — трансформер, decimal.js или хранить деньги целыми.
:::

::: details Как скрыть колонку, например хеш пароля?
`@Column({ select: false })` — колонка не выбирается в find. Где нужна — `addSelect('user.passwordHash')` в QueryBuilder. Плюс никогда не отдавать сущность в ответ API напрямую, а маппить в DTO. В MiniCloud — ровно так.
:::

::: details Почему в MiniCloud две сущности для таблицы servers?
api и worker — отдельные процессы, воркеру нужны только статус и IP, и он не должен зависеть от кода api. Схемой владеет api через миграции, у обоих `synchronize: false`. Цена — следить за совместимостью, это ловит e2e-прогон; альтернатива — общий пакет сущностей.
:::

::: details Чем TypeORM отличается от Prisma?
TypeORM — классы с декораторами, Repository и QueryBuilder, официальная интеграция с Nest, но слабее типизация сырых запросов и есть грабли. Prisma — декларативная схема и сгенерированный строго типизированный клиент, отличный DX, но сложные запросы неудобны и уходят в raw SQL. Drizzle — почти SQL с типами, MikroORM — Unit of Work и Identity Map.
:::

## Шпаргалка

- DataSource → EntityManager → Repository → QueryBuilder. В Nest: `forRoot`, `forFeature`, `@InjectRepository`.
- `@PrimaryGeneratedColumn('uuid')` в MySQL — UUID v4 генерирует приложение.
- Связи: ManyToOne — owning side с `@JoinColumn`; по умолчанию не грузятся. Eager/lazy — нет.
- `save` = SELECT + INSERT/UPDATE + хуки; `update(criteria)` = один UPDATE + `affected`. CAS — только `update`.
- `undefined` в `where` выбрасывается → используй валидацию и `IsNull()`.
- QueryBuilder: параметры `:name`, `:...ids`; `getRawMany` для агрегатов (числа строками); `skip/take` при JOIN.
- Транзакции: `dataSource.transaction(async (manager) => ...)`, внутри только `manager`; QueryRunner — `release()` в `finally`.
- Миграции: `create`/`generate` (ревьюить!)/`run`/`revert`, таблица `migrations`. `synchronize: false` всегда; отдельный сервис `migrate`.
- Listeners не срабатывают на `update/insert/delete` — бизнес-логику на них не вешать.
- Грабли MySQL: `timezone: 'Z'`, BIGINT/DECIMAL/COUNT строкой, `select: false`.
- Две сущности `servers` в MiniCloud: api владеет схемой, worker — тонкий маппинг.

## Почитать

- [TypeORM — документация](https://typeorm.io/)
- [NestJS — Database (TypeORM)](https://docs.nestjs.com/techniques/database)
- [TypeORM на GitHub](https://github.com/typeorm/typeorm)
- [Prisma — документация](https://www.prisma.io/docs)
- [Drizzle ORM — документация](https://orm.drizzle.team/)
- [MikroORM — документация](https://mikro-orm.io/)
