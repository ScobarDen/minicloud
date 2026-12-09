# MySQL на практике

В вакансии прямо написано «реляционные БД (MySQL)». Кроме SQL, спросят про типы данных и деньги, таймзоны, кодировки, репликацию и её лаг, пул соединений, бэкапы и «чем MySQL отличается от PostgreSQL». А для облачного провайдера ещё и про масштабирование. Здесь — всё это с привязкой к тому, как MySQL 8.4 поднят в MiniCloud.

## InnoDB vs MyISAM

**Движок хранения (storage engine)** — подсистема, которая физически хранит таблицу. В MySQL движок задаётся на таблицу: `ENGINE=InnoDB`.

|                           | InnoDB (дефолт с 5.5)                  | MyISAM (legacy)                      |
| ------------------------- | -------------------------------------- | ------------------------------------ |
| Транзакции, ROLLBACK      | Да                                     | Нет                                  |
| Блокировки                | На строки, MVCC                        | На всю таблицу                       |
| Внешние ключи             | Да                                     | Нет (молча игнорирует)               |
| Восстановление после сбоя | Redo/undo log, crash-safe              | Таблицы бьются, нужен `REPAIR TABLE` |
| Хранение                  | Кластерный индекс по PK                | Куча (heap) + отдельные индексы      |
| `COUNT(*)` без WHERE      | Считает (из-за MVCC точного числа нет) | Мгновенно, хранит счётчик            |
| Когда сейчас              | Всегда                                 | Практически никогда                  |

В миграции MiniCloud каждая таблица явно создаётся с `ENGINE=InnoDB`. Другие движки знать по названию: `MEMORY` (в памяти, теряется при рестарте), `ARCHIVE`, `CSV`, `MyRocks` (LSM-дерево, у Percona/MariaDB — для write-heavy).

## Типы данных и как выбирать

### Целые числа

| Тип        | Байт | Диапазон (signed) | UNSIGNED    |
| ---------- | ---- | ----------------- | ----------- |
| `TINYINT`  | 1    | −128…127          | 0…255       |
| `SMALLINT` | 2    | ±32 тыс.          | 0…65 535    |
| `INT`      | 4    | ±2,1 млрд         | 0…4,29 млрд |
| `BIGINT`   | 8    | ±9,2·10¹⁸         | 0…1,8·10¹⁹  |

- `AUTO_INCREMENT` PK на растущей таблице (события, логи, заказы) — сразу `BIGINT`. Переполнение INT-ключа — реальная авария: «вставки падают», а `ALTER` на миллиардной таблице — часы.
- `INT(11)` — это **ширина отображения (display width)**, а не размер; с 8.0.17 устарело. `INT(1)` и `INT(11)` хранят одно и то же.
- `BOOLEAN` в MySQL = `TINYINT(1)`.

### Деньги: DECIMAL, а не FLOAT

```sql
SELECT 0.1 + 0.2 = 0.3;                                       -- 1 для DECIMAL-литералов
SELECT CAST(0.1 AS DOUBLE) + CAST(0.2 AS DOUBLE) = 0.3;       -- 0: двоичная плавающая точка
CREATE TABLE invoices (amount DECIMAL(12, 2) NOT NULL);       -- 10 знаков до запятой, 2 после, точно
```

- `FLOAT`/`DOUBLE` — приближённые, копейки «уплывают» при суммировании.
- `DECIMAL(p, s)` — точное десятичное. Для денег — оно или целое число в минимальных единицах (копейки/центы) в `BIGINT`.
- В JS `number` — тоже double. Драйвер mysql2 отдаёт `DECIMAL` **строкой** (`"9.00"`), чтобы не потерять точность; на стороне Node считают через `decimal.js`/`big.js` или в целых копейках.

::: tip В MiniCloud
`plans.price_monthly` — `int`. Комментарий в [`plan.entity.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/plans/entities/plan.entity.ts) объясняет: DECIMAL пришёл бы строкой и протёк бы в API как `"9.00"`, а для песочницы хватает целых единиц. На собесе: «в проде — DECIMAL или BIGINT в копейках, и трансформер на уровне ORM».
:::

### Строки: VARCHAR vs TEXT vs CHAR

|          | `CHAR(n)`                                   | `VARCHAR(n)`                                  | `TEXT` / `MEDIUMTEXT` / `LONGTEXT`                                     |
| -------- | ------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------- |
| Хранение | Фиксированная длина, дополняется пробелами  | Длина + 1–2 байта префикса                    | До 64 КБ / 16 МБ / 4 ГБ, может уходить в отдельные страницы (off-page) |
| `n`      | В символах                                  | В символах (байты = символы × до 4 в utf8mb4) | —                                                                      |
| Индекс   | Полный                                      | Полный (до лимита 3072 байт на ключ)          | Только префиксный `KEY (col(100))` или FULLTEXT                        |
| DEFAULT  | Да                                          | Да                                            | Только выражением, с 8.0.13                                            |
| Когда    | Коды фиксированной длины (страна `CHAR(2)`) | Почти всегда для коротких строк               | Тексты, описания, тела писем                                           |

Лимит строки таблицы — 65 535 байт на все VARCHAR вместе. Не ставь `VARCHAR(255)` «на всякий случай» везде: размер влияет на временные таблицы и сортировку в памяти. В MiniCloud длины осмысленные: `name varchar(64)`, `status varchar(16)`, `ip varchar(45)` (максимум для IPv6 с IPv4-хвостом).

### DATETIME vs TIMESTAMP и таймзоны

|                 | `DATETIME`                                         | `TIMESTAMP`                                                                       |
| --------------- | -------------------------------------------------- | --------------------------------------------------------------------------------- |
| Что хранит      | «Настенное время» без таймзоны, как написали       | Момент в UTC; при записи конвертирует из `time_zone` сессии, при чтении — обратно |
| Диапазон        | 1000–9999 год                                      | 1970 — **2038-01-19** (проблема 2038)                                             |
| Размер          | 5 байт + дробная часть                             | 4 байта + дробная часть                                                           |
| Дробные секунды | `DATETIME(3)` — миллисекунды, `(6)` — микросекунды | Так же                                                                            |

Правило: **храни всё в UTC**, конвертируй в локальное время на клиенте. С DATETIME это договорённость, которую должны соблюдать все: приложение, драйвер и сам MySQL.

В MiniCloud ([`typeorm-options.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/typeorm-options.ts)): `datetime(3)` + `timezone: 'Z'`. Опция уходит в mysql2: JS `Date` при записи сериализуется в UTC-строку, а прочитанный DATETIME трактуется как UTC. Без неё драйвер использует локальную таймзону процесса Node, и `createdAt` «едет» на разницу таймзон между машинами.

::: warning Подводный камень
`DEFAULT CURRENT_TIMESTAMP(3)` и `ON UPDATE CURRENT_TIMESTAMP(3)` вычисляет **MySQL** в таймзоне сессии (`@@session.time_zone`, по умолчанию `SYSTEM`). В официальном Docker-образе MySQL системная зона — UTC, поэтому `created_at` из DEFAULT и даты, которые пишет приложение, совпадают. Если база окажется на сервере в `Europe/Moscow` — разъедутся на 3 часа. Надёжно: `default-time-zone='+00:00'` в конфиге сервера или `SET time_zone = '+00:00'` при открытии соединения.
:::

### JSON

```sql
ALTER TABLE servers ADD COLUMN meta JSON NULL;
UPDATE servers SET meta = JSON_OBJECT('region', 'msk-1', 'tags', JSON_ARRAY('web', 'prod')) WHERE id = ?;
SELECT id, meta->>'$.region' AS region FROM servers WHERE meta->>'$.region' = 'msk-1';

-- индекс по полю JSON — через генерируемую колонку
ALTER TABLE servers
  ADD COLUMN region VARCHAR(16) GENERATED ALWAYS AS (meta->>'$.region') VIRTUAL,
  ADD KEY idx_servers_region (region);

-- multi-valued index (8.0.17+) для поиска по массиву
ALTER TABLE servers ADD KEY idx_tags ((CAST(meta->'$.tags' AS CHAR(32) ARRAY)));
SELECT id FROM servers WHERE 'web' MEMBER OF (meta->'$.tags');
```

Хранится в бинарном формате, валидируется при записи. Хорош для **редко фильтруемых**, разнородных атрибутов (настройки, метаданные провайдера). Плох как замена схемы: нет FK, типов, нормальных индексов «из коробки».

### ENUM — за и против

```sql
status ENUM('pending','provisioning','running','failed','starting','stopping','stopped','deleting','deleted') NOT NULL
```

| За                        | Против                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| 1–2 байта вместо строки   | Новое значение — `ALTER TABLE` (добавление в конец обычно быстрое, изменение порядка — перестройка) |
| База сама не пустит мусор | Сортировка по порядку объявления, а не по алфавиту                                                  |
| Читается как строка       | Список значений продублирован в коде и в схеме                                                      |
|                           | Не переносится между СУБД один в один                                                               |

MiniCloud хранит статус как `varchar(16)`, а допустимые значения и переходы держит машина состояний в `packages/contracts`. Компромисс, который я бы добавил: `CHECK (status IN (...))` — база отсекает мусор, а изменить CHECK проще, чем ENUM.

### UUID: CHAR(36) vs BINARY(16)

|                      | `CHAR(36)`/`VARCHAR(36)`                   | `BINARY(16)`            |
| -------------------- | ------------------------------------------ | ----------------------- |
| Размер               | 36 символов, в utf8mb4-индексе до 144 байт | 16 байт                 |
| Читаемость в консоли | `f3a1c2...`                                | Нужен `BIN_TO_UUID(id)` |
| Сравнение            | Строковое, с collation                     | Побайтовое, быстрее     |
| Удобство в ORM       | Строка как есть                            | Нужен трансформер       |

`UUID_TO_BIN(uuid, 1)` переставляет части времени в UUID v1, делая ключи монотонными — лучше для кластерного индекса. Современная альтернатива — UUID v7 (время в старших битах), генерируется в приложении. В MiniCloud — `varchar(36)` и UUID v4 из TypeORM: выбор в пользу простоты.

## Кодировка: utf8mb4 и collation

- `utf8` в MySQL исторически = `utf8mb3`: до 3 байт на символ, **эмодзи и часть иероглифов не влезают** (ошибка `Incorrect string value: '\xF0\x9F...'`). Всегда `utf8mb4` — настоящий UTF-8, до 4 байт. Дефолт с MySQL 8.0.
- **Collation (правило сравнения)** — как сравниваются и сортируются строки. Дефолт MySQL 8 — `utf8mb4_0900_ai_ci`: `ai` — accent-insensitive (`e` = `é`), `ci` — case-insensitive (`A` = `a`).
- Collation влияет на `WHERE`, `ORDER BY`, `GROUP BY` и **на UNIQUE**: при `_ci` `Bob@x.io` и `bob@x.io` — дубликат.
- `utf8mb4_bin` / `utf8mb4_0900_as_cs` — точное сравнение (токены, хеши, коды).
- JOIN по колонкам с разными charset/collation может не использовать индекс.

```sql
SHOW VARIABLES LIKE 'character_set_server';
SHOW VARIABLES LIKE 'collation_server';
SELECT TABLE_NAME, TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'minicloud';
```

Миграция MiniCloud не задаёт charset явно — берётся дефолт сервера MySQL 8.4 (`utf8mb4`, `utf8mb4_0900_ai_ci`). Значит, уникальность e-mail регистронезависима на уровне базы, а `AuthService` дополнительно приводит e-mail к нижнему регистру. В проде я бы прописал `DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci` в DDL явно — чтобы не зависеть от настроек сервера.

## Ограничения: FK, CHECK, NOT NULL, strict mode

```sql
-- FK с действием при удалении родителя
CONSTRAINT fk_server_events_server FOREIGN KEY (server_id) REFERENCES servers (id) ON DELETE CASCADE

-- CHECK реально проверяется только с MySQL 8.0.16 (раньше молча игнорировался!)
ALTER TABLE plans ADD CONSTRAINT chk_plans_price CHECK (price_monthly >= 0);
ALTER TABLE servers ADD CONSTRAINT chk_servers_status
  CHECK (status IN ('pending','provisioning','running','failed','starting','stopping','stopped','deleting','deleted'));
```

| `ON DELETE`                       | Что будет с детьми                               |
| --------------------------------- | ------------------------------------------------ |
| `RESTRICT` / `NO ACTION` (дефолт) | Удалить родителя с детьми нельзя                 |
| `CASCADE`                         | Дети удаляются вместе с родителем                |
| `SET NULL`                        | FK у детей обнуляется (колонка должна быть NULL) |

В MiniCloud: `server_events → servers` — `CASCADE` (история без сервера бессмысленна), `servers → users` и `servers → plans` — дефолтный `RESTRICT` (нельзя удалить тариф, на котором есть серверы).

**Strict mode**: `sql_mode` по умолчанию содержит `STRICT_TRANS_TABLES` — слишком длинная строка или NULL в NOT NULL вызывает ошибку. Без него MySQL молча обрежет строку и вставит `''`/`0` — источник порчи данных. Никогда не выключай.

## Репликация

**Репликация (replication)**: изменения с основного сервера (**source**, раньше master) передаются на **реплики (replicas)**, раньше slave.

```mermaid
flowchart LR
  App["api (NestJS)"] -- "writes + critical reads" --> S[("source")]
  App -- "reads" --> R1[("replica 1")]
  App -- "reads" --> R2[("replica 2")]
  S -- "binlog events" --> R1
  S -- "binlog events" --> R2
```

Механика: source пишет изменения в **binlog**, реплика забирает их потоком I/O в свой **relay log**, SQL-поток (applier) применяет. Позиция отслеживается по **GTID** (global transaction identifier).

| Режим                              | Как работает                                                                   | Цена                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------- |
| Асинхронная (дефолт)               | Source коммитит, не дожидаясь реплик                                           | При падении source последние транзакции могут не доехать |
| Полусинхронная (semi-sync)         | Коммит подтверждается клиенту, когда хотя бы одна реплика **получила** событие | +RTT к каждому коммиту, но потерь при failover почти нет |
| Group Replication / InnoDB Cluster | Консенсус (Paxos) между узлами, автоматический failover                        | Сложнее, чувствительна к сети                            |

### Replication lag и read-after-write

**Задержка репликации (replication lag)** — реплика отстаёт от source на миллисекунды… минуты (тяжёлый `ALTER`, длинная транзакция, однопоточное применение). Мониторинг — `SHOW REPLICA STATUS` → `Seconds_Behind_Source`.

Проблема **read-your-writes (read-after-write consistency)**: пользователь заказал сервер (запись в source), страница перезагрузилась, список прочитан с реплики — сервера нет. Решения:

- читать «свои» данные с source N секунд после записи (флаг в сессии/cookie);
- критичные чтения (сразу после записи, проверки перед записью) — всегда с source;
- дождаться GTID на реплике: `SELECT WAIT_FOR_EXECUTED_GTID_SET(?, 1)`;
- данные «после действия» отдавать из ответа на запись, а не перечитывать — так делает MiniCloud: `POST /servers` возвращает созданный сервер, а статусы приходят по SSE.

В TypeORM есть опция `replication: { master: {...}, slaves: [...] }`: обычные чтения через репозиторий идут на реплики, запись и транзакции — на master. В MiniCloud одна база, реплик нет.

## Масштабирование

| Приём                            | Что масштабирует              | Суть                                                            |
| -------------------------------- | ----------------------------- | --------------------------------------------------------------- |
| Вертикальное (scale up)          | Всё                           | Больше CPU/RAM/IOPS. Первое, что делают, — дёшево по усилиям    |
| Индексы, запросы, кэш            | Чтение                        | Часто дают больше, чем железо                                   |
| Read replicas                    | Чтение                        | Читаем с реплик; запись всё равно в один source                 |
| Партиционирование (partitioning) | Управление большими таблицами | **Одна** таблица на **одном** сервере разбита на части по ключу |
| Шардирование (sharding)          | Запись и объём                | Данные разнесены по **разным серверам** по ключу шардирования   |

### Партиционирование

```sql
CREATE TABLE server_events_p (
  id BIGINT NOT NULL AUTO_INCREMENT,
  server_id VARCHAR(36) NOT NULL,
  to_status VARCHAR(16) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id, created_at)          -- ключ партиционирования обязан входить во все UNIQUE/PK
)
PARTITION BY RANGE COLUMNS (created_at) (
  PARTITION p2026_11 VALUES LESS THAN ('2026-12-01'),
  PARTITION p2026_12 VALUES LESS THAN ('2027-01-01'),
  PARTITION pmax VALUES LESS THAN (MAXVALUE)
);
ALTER TABLE server_events_p DROP PARTITION p2026_11;   -- удалить месяц мгновенно, без DELETE
```

- Плюсы: **partition pruning** (запрос с условием по `created_at` читает только нужные партиции), мгновенное удаление старых данных, обслуживание по частям.
- Минусы: ключ партиционирования в каждом UNIQUE, **FK не поддерживаются** в партиционированных таблицах InnoDB, запросы без ключа сканируют все партиции.

### Шардирование

- Ключ шардирования (shard key) выбирают так, чтобы большинство запросов шло в один шард. Для MiniCloud естественный — `owner_id`: все серверы и события клиента на одном шарде.
- Цена: JOIN-ы и транзакции между шардами, глобальная уникальность (вот где нужны UUID), решардинг, отчёты «по всем» (scatter-gather).
- Инструменты: шардирование в приложении, Vitess, ProxySQL; или NewSQL (TiDB, CockroachDB) / managed-решения облака.

## Пул соединений

Открыть соединение с MySQL дорого: TCP-handshake, TLS, аутентификация, а на сервере — поток (thread) на каждое соединение. **Пул соединений (connection pool)** держит набор открытых соединений и выдаёт их запросам.

- Размер пула **не равен** «чем больше, тем лучше»: база эффективно обрабатывает число параллельных запросов порядка числа ядер × небольшой множитель. Сотни активных соединений — переключение контекста и конкуренция за блокировки.
- Важное ограничение: `экземпляры приложения × размер пула ≤ max_connections` (дефолт 151) с запасом под админку, миграции, реплики. 10 подов api по 20 соединений = 200 — уже не влезает.
- Транзакция занимает соединение на всё время жизни — ещё одна причина держать транзакции короткими.
- Утечка соединений: ручной `QueryRunner` без `release()` в `finally` — пул заканчивается, запросы висят.

```ts
TypeOrmModule.forRoot({
  type: 'mysql',
  // ...
  poolSize: 20, // TypeORM передаёт в mysql2 как connectionLimit
  extra: {
    connectionLimit: 20, // то же напрямую драйверу; extra перекрывает
    waitForConnections: true, // ждать свободное соединение, а не падать
    queueLimit: 0, // 0 — очередь без ограничения
  },
});
```

В MiniCloud размер пула не задан, поэтому действует дефолт mysql2 — 10 соединений на процесс (у api и worker свои пулы). Для песочницы достаточно; при масштабировании api на несколько реплик посчитал бы бюджет `max_connections`. Для сотен экземпляров ставят прокси-пулер (ProxySQL, RDS Proxy).

## Бэкапы

| Способ                                                   | Как                                                   | Когда                                                                 |
| -------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------- |
| Логический: `mysqldump`                                  | SQL-скрипт с `CREATE` и `INSERT`                      | Небольшие базы, перенос между версиями                                |
| Логический: MySQL Shell `util.dumpInstance()`            | Параллельный дамп/загрузка                            | Средние базы, быстрее mysqldump                                       |
| Физический: Percona XtraBackup / MySQL Enterprise Backup | Копия файлов InnoDB на ходу                           | Большие базы — восстановление в разы быстрее                          |
| Снапшот диска                                            | Snapshot тома облака                                  | Быстро, но нужна консистентность (flush/freeze)                       |
| Point-in-time recovery (PITR)                            | Полный бэкап + проигрывание binlog до нужного момента | «Восстановить на 14:31, перед тем как кто-то сделал DELETE без WHERE» |

```bash
# консистентный дамп InnoDB без блокировки таблиц + позиция binlog для PITR
mysqldump --single-transaction --routines --triggers --source-data=2 minicloud > minicloud.sql

# PITR: восстановили дамп, затем докатили binlog до момента аварии
mysqlbinlog --start-position=157 --stop-datetime="2026-12-09 14:31:00" binlog.000042 | mysql minicloud
```

Бэкап, который ни разу не восстанавливали, — не бэкап. Регулярные тестовые восстановления, хранение вне основного региона (правило 3-2-1), шифрование. Реплика — **не бэкап**: `DROP TABLE` реплицируется мгновенно.

В MiniCloud данные живут в именованном Docker-томе `mysql-data` — переживают `docker compose down`, но не `down -v`. Бэкапов нет, для песочницы это нормально.

## Binlog и CDC

**Binlog (binary log)** — журнал всех изменений данных на уровне сервера. Используется для репликации, PITR и **CDC (Change Data Capture)**.

- Форматы: `ROW` (дефолт в 8.0, пишет изменённые строки — надёжно), `STATEMENT` (пишет SQL — компактно, но недетерминированные функции ломают реплику), `MIXED`.
- **Debezium** читает binlog как реплика и публикует каждое изменение строки событием в Kafka. Применения: синхронизация поискового индекса и кэша, выгрузка в DWH/ClickHouse, transactional outbox без своего relay (Debezium читает таблицу `outbox`).
- Не путать binlog (уровень сервера, логический) и redo log (уровень InnoDB, физический, для crash recovery).

## MySQL vs PostgreSQL

|                       | MySQL (InnoDB)                                                | PostgreSQL                                                               |
| --------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Изоляция по умолчанию | REPEATABLE READ                                               | READ COMMITTED                                                           |
| Lost update на RR     | Не детектирует                                                | Ошибка сериализации                                                      |
| Хранение              | Кластерный индекс по PK                                       | Куча (heap), все индексы вторичные                                       |
| MVCC                  | Undo log, старые версии отдельно                              | Старые версии в самой таблице, нужен VACUUM                              |
| DDL в транзакции      | Нет, неявный COMMIT                                           | Да, транзакционный DDL                                                   |
| `RETURNING`           | Нет (есть в MariaDB)                                          | Да                                                                       |
| Upsert                | `ON DUPLICATE KEY UPDATE`                                     | `ON CONFLICT ... DO UPDATE`                                              |
| Типы                  | Базовые + JSON                                                | Богаче: массивы, JSONB с GIN-индексами, range, `uuid`, enum-тип, PostGIS |
| Индексы               | B+tree, FULLTEXT, spatial, функциональные                     | B-tree, GIN, GiST, BRIN, hash, частичные (partial) индексы               |
| CHECK                 | С 8.0.16                                                      | Всегда                                                                   |
| `FULL OUTER JOIN`     | Нет                                                           | Да                                                                       |
| Репликация            | Простая и зрелая, binlog                                      | Физическая (WAL) и логическая                                            |
| Сильные стороны       | Простота, скорость простых OLTP-запросов, экосистема (Vitess) | Сложные запросы, расширения, строгость, богатые типы                     |

Как ответить «что выбрать»: «Для типичного OLTP оба отлично. MySQL — если команда и инфраструктура на нём, нужна простая репликация и предсказуемость. PostgreSQL — если нужны сложная аналитика, JSONB, геоданные, транзакционные миграции».

## Аутентификация: caching_sha2_password и allowPublicKeyRetrieval

Реальный кейс MiniCloud. В [`typeorm-options.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/typeorm-options.ts) и [`worker.module.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/worker.module.ts) стоит:

```ts
extra: {
  // MySQL 8 аутентифицирует через caching_sha2_password, которому на
  // соединении без TLS нужен RSA-ключ сервера...
  allowPublicKeyRetrieval: true,
},
```

Что происходит:

1. С MySQL 8.0 дефолтный плагин аутентификации — **`caching_sha2_password`** (SHA-256). Старый `mysql_native_password` (SHA-1) устарел, в MySQL 8.4 (версия в `docker-compose.yml`) по умолчанию выключен, в 9.x удалён.
2. **Быстрый путь (fast auth)**: сервер держит в памяти кэш хешей; если пользователь уже входил, хватает обмена scramble-хешами, пароль не передаётся.
3. **Полный путь (full auth)** — когда кэш пуст: первый вход после рестарта MySQL, после `FLUSH PRIVILEGES`, смены пароля. Тут серверу нужен сам пароль. По TLS он идёт как есть; **без TLS** клиент шифрует пароль **публичным RSA-ключом сервера**.
4. Ключ у клиента либо заранее есть (`serverPublicKey`), либо его надо запросить у сервера. Запросить по незашифрованному каналу — риск MITM: злоумышленник подсунет свой ключ и расшифрует пароль. Поэтому mysql2 (как и JDBC-коннектор) по умолчанию это **запрещает** и падает с ошибкой «нужен публичный ключ сервера», а `allowPublicKeyRetrieval: true` разрешает.

Типичная картина без флага: стек поднимается в Docker, `migrate` падает на подключении. Если перед этим кто-то зашёл в базу через `mysql` CLI (по сокету/TLS), кэш прогрет — и всё «внезапно» начинает работать. Плавающий баг.

Решения:

| Вариант                          | Где уместно                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `allowPublicKeyRetrieval: true`  | Изолированная сеть (compose, dev) — выбор MiniCloud, с комментарием про прод |
| TLS: опция `ssl`                 | Прод: пароль защищён каналом, ключ не нужен                                  |
| `serverPublicKey` (ключ заранее) | Без TLS, но с доверенным ключом                                              |
| Вернуть `mysql_native_password`  | Не надо: устарел и удалён в новых версиях                                    |

## Полезные команды

```sql
SHOW FULL PROCESSLIST;                         -- кто подключён и что выполняет
KILL 1234;                                     -- убить соединение (KILL QUERY 1234 — только запрос)
SHOW ENGINE INNODB STATUS\G                    -- блокировки, последний deadlock, buffer pool, history list
SHOW CREATE TABLE servers\G
SHOW INDEX FROM servers;                       -- индексы и кардинальность
SHOW VARIABLES LIKE 'max_connections';
SHOW GLOBAL STATUS LIKE 'Threads_connected';
SHOW REPLICA STATUS\G                          -- лаг и ошибки репликации

-- размер таблиц
SELECT TABLE_NAME, TABLE_ROWS,
       ROUND((DATA_LENGTH + INDEX_LENGTH) / 1024 / 1024, 1) AS size_mb
FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'minicloud' ORDER BY size_mb DESC;

-- открытые транзакции (ищем «висящие»)
SELECT trx_id, trx_started, trx_mysql_thread_id, trx_query
FROM information_schema.INNODB_TRX ORDER BY trx_started;

-- кто кого ждёт
SELECT * FROM performance_schema.data_lock_waits;
SELECT * FROM sys.innodb_lock_waits\G

-- неиспользуемые и дублирующие индексы
SELECT * FROM sys.schema_unused_indexes WHERE object_schema = 'minicloud';
SELECT * FROM sys.schema_redundant_indexes WHERE table_schema = 'minicloud';
```

### Изменение схемы на живой таблице

`ALTER TABLE` на большой таблице может блокировать запись. MySQL 8 умеет **online DDL**: `ALGORITHM=INSTANT` (добавить колонку в конец — мгновенно), `ALGORITHM=INPLACE, LOCK=NONE` (создать индекс без блокировки записи). Для тяжёлых изменений — `gh-ost` или `pt-online-schema-change`: копируют таблицу в фоне и переключают атомарным RENAME.

```sql
ALTER TABLE servers ADD COLUMN region VARCHAR(16) NULL, ALGORITHM=INSTANT;
ALTER TABLE servers ADD KEY idx_servers_owner_created (owner_id, created_at), ALGORITHM=INPLACE, LOCK=NONE;
```

Индекс `idx_servers_owner_created` в MiniCloud настоящий: его добавляет отдельная миграция [1733650000001-ServersOwnerCreatedIndex.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/migrations/1733650000001-ServersOwnerCreatedIndex.ts) (обычным `CREATE INDEX`, InnoDB и так строит вторичный индекс online), чтобы `list()` клиента шёл без filesort — разбор EXPLAIN в [Индексах](/data/indexes).

## Когда нужен не SQL

| Хранилище                      | Тип                 | Когда                                                                      | Пример для MiniCloud                                                                   |
| ------------------------------ | ------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **Redis**                      | In-memory key-value | Кэш, сессии, rate limiting, распределённые блокировки, счётчики, pub/sub   | Pub/sub для SSE, когда api запущен в нескольких репликах; rate limit на заказ серверов |
| **ClickHouse**                 | Колоночная OLAP     | Аналитика по миллиардам строк: метрики, логи, события, агрегаты за секунды | Метрики CPU/трафика серверов, аналитика по `server_events`                             |
| **Elasticsearch / OpenSearch** | Поисковый движок    | Полнотекстовый поиск, морфология, опечатки, фасеты; логи (ELK)             | Поиск в консоли поддержки вместо `LIKE '%q%'`                                          |
| **MongoDB**                    | Документная         | Гибкая/разнородная схема, документы целиком, быстрый старт                 | Каталог образов ОС с разными атрибутами — спорно, JSON в MySQL часто хватает           |
| **Kafka**                      | Журнал событий      | Поток событий, CDC, event sourcing, интеграции — не база для запросов      | Шина событий между сервисами облака                                                    |
| **S3 / объектное хранилище**   | Blob                | Файлы, бэкапы, образы дисков                                               | Снапшоты и образы серверов                                                             |

Правило: реляционная база — источник истины (source of truth) для транзакционных данных; остальное — специализированные проекции, которые можно перестроить.

## В MiniCloud

- [`docker-compose.yml`](https://github.com/ScobarDen/minicloud/blob/main/docker-compose.yml) — `mysql:8.4`, именованный том `mysql-data`, healthcheck через `mysqladmin ping`, порядок старта `mysql → migrate → api, worker`.
- [`typeorm-options.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/typeorm-options.ts) — `timezone: 'Z'`, `synchronize: false`, `allowPublicKeyRetrieval` с объяснением.
- [`config.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/config.ts) — параметры подключения из переменных окружения.
- [Миграция](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/migrations/1733650000000-InitSchema.ts) — `ENGINE=InnoDB`, `datetime(3)`, `ON UPDATE CURRENT_TIMESTAMP(3)`, FK с `ON DELETE CASCADE`.
- [`plan.entity.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/plans/entities/plan.entity.ts) — `int` вместо `decimal` для цены и почему.

Чего нет и что бы добавил: реплик и TLS к базе, явного размера пула, явного charset/collation в DDL, CHECK на статус, бэкапов и PITR.

## Вопросы на собеседовании

::: details Чем InnoDB отличается от MyISAM?
InnoDB — транзакции, блокировки строк с MVCC, внешние ключи, crash recovery, кластерный индекс по PK. MyISAM — без транзакций и FK, блокирует всю таблицу, бьётся при падении. Сейчас всегда InnoDB.
:::

::: details Какой тип для денег?
DECIMAL с фиксированной точностью или целое число минимальных единиц в BIGINT. FLOAT/DOUBLE приближённые и теряют копейки. В Node mysql2 отдаёт DECIMAL строкой — считаем через библиотеку десятичной арифметики или в целых копейках.
:::

::: details DATETIME или TIMESTAMP?
TIMESTAMP хранит момент в UTC и конвертирует по таймзоне сессии, но ограничен 2038 годом. DATETIME хранит значение как есть без зоны, диапазон до 9999 года. Частый выбор — DATETIME, но всё строго в UTC: в MiniCloud `datetime(3)` и `timezone: 'Z'` в драйвере.
:::

::: details Почему utf8mb4, а не utf8?
`utf8` в MySQL — это utf8mb3, максимум 3 байта на символ, эмодзи не влезают и вставка падает. utf8mb4 — полноценный UTF-8. Дефолт в MySQL 8.
:::

::: details Что такое collation и где она стреляет?
Правило сравнения и сортировки строк. Дефолтная `utf8mb4_0900_ai_ci` нечувствительна к регистру и диакритике — это влияет на WHERE, ORDER BY и UNIQUE: `Bob@x.io` и `bob@x.io` — дубликат. JOIN по колонкам с разной collation может не использовать индекс.
:::

::: details ENUM — хорошая идея?
Компактно и база не пустит мусор, но добавление значения — ALTER TABLE, сортировка по порядку объявления, дублирование списка в коде. Альтернатива — VARCHAR плюс CHECK или справочная таблица с FK. В MiniCloud — VARCHAR и машина состояний в общем пакете контрактов.
:::

::: details Как хранить UUID в MySQL?
Лучше BINARY(16) через `UUID_TO_BIN(uuid, 1)` или UUID v7: 16 байт и почти монотонные значения для кластерного индекса. CHAR(36) читается глазами, но в 2+ раза толще и раздувает все вторичные индексы.
:::

::: details Как работает репликация MySQL?
Source пишет изменения в binlog, реплика читает их в relay log и применяет. По умолчанию асинхронно — возможны потери последних транзакций при падении source. Полусинхронная ждёт подтверждения получения хотя бы одной репликой. Group Replication — консенсус и автоматический failover.
:::

::: details Что такое replication lag и read-after-write?
Реплика отстаёт от source. Пользователь записал данные в source, прочитал с реплики — и не видит своей записи. Лечится чтением с source сразу после записи, привязкой сессии к source на время, ожиданием GTID на реплике или отдачей результата прямо из ответа на запись.
:::

::: details Партиционирование vs шардирование?
Партиционирование делит одну таблицу на части на одном сервере — для pruning и быстрого удаления старых данных, запись не масштабирует. Шардирование разносит данные по разным серверам по ключу — масштабирует запись и объём, но ломает JOIN-ы и транзакции между шардами.
:::

::: details Зачем пул соединений и какого он размера?
Соединение дорогое: handshake, TLS, аутентификация, поток на сервере. Пул переиспользует соединения. Размер небольшой — порядка ядер базы, а сумма по всем экземплярам приложения должна влезать в `max_connections` с запасом. В TypeORM — `poolSize` или `extra.connectionLimit`, дефолт mysql2 — 10.
:::

::: details Как делаешь бэкапы и восстановление на момент времени?
Регулярный полный бэкап — `mysqldump --single-transaction` для небольших баз или XtraBackup для больших — плюс сохранение binlog. PITR: восстанавливаем полный бэкап и проигрываем binlog до нужного момента через mysqlbinlog. И регулярно тестируем восстановление. Реплика — не бэкап.
:::

::: details Что такое binlog и CDC?
Binlog — журнал изменений данных на уровне сервера, основа репликации и PITR. CDC читает его и превращает изменения строк в события — например, Debezium публикует их в Kafka. Используют для синхронизации поиска и кэша, выгрузки в аналитику и outbox.
:::

::: details MySQL или PostgreSQL?
Для обычного OLTP годятся оба. Отличия: дефолтная изоляция RR против RC, кластерный индекс против heap, транзакционный DDL и RETURNING в Postgres, богаче типы и индексы (JSONB, GIN, частичные). MySQL проще в эксплуатации и репликации, Postgres сильнее в сложных запросах и расширениях.
:::

::: details Зачем в MiniCloud allowPublicKeyRetrieval?
MySQL 8 использует caching_sha2_password. Когда кэш хешей на сервере пуст, нужна полная аутентификация, и без TLS клиент шифрует пароль RSA-ключом сервера. Получать этот ключ по открытому каналу небезопасно (MITM), поэтому mysql2 по умолчанию запрещает. В изолированной compose-сети это разрешено флагом, в проде правильно подключаться по TLS.
:::

::: details Как изменить схему огромной таблицы без простоя?
Online DDL MySQL 8: INSTANT для добавления колонки, INPLACE с LOCK=NONE для индекса. Для тяжёлых изменений — gh-ost или pt-online-schema-change: копия таблицы в фоне, догон изменений и атомарный RENAME. Плюс миграции в стиле expand/contract, чтобы старый и новый код работали с обеими версиями схемы.
:::

::: details Когда брать не реляционную базу?
Redis — кэш, сессии, счётчики, блокировки. ClickHouse — аналитика по огромным объёмам. Elasticsearch — полнотекстовый поиск и логи. MongoDB — документы с гибкой схемой. Реляционная база остаётся источником истины, остальные — проекции под конкретный паттерн доступа.
:::

## Шпаргалка

- Только InnoDB. MyISAM — без транзакций и FK.
- Деньги: DECIMAL или BIGINT в копейках; mysql2 отдаёт DECIMAL и BIGINT строкой (через TypeORM).
- `INT(11)` — ширина отображения, не размер. Растущий PK — BIGINT.
- Время: всё в UTC. `DATETIME(3)` + `timezone: 'Z'`; помни, что `CURRENT_TIMESTAMP` — в зоне сессии MySQL. TIMESTAMP ограничен 2038.
- `utf8mb4` всегда; дефолтная collation `utf8mb4_0900_ai_ci` регистронезависима, включая UNIQUE.
- CHECK работает с 8.0.16; strict mode не выключать.
- Репликация: binlog → relay log → apply; async/semi-sync/group. Лаг → read-your-writes.
- Партиционирование — одна таблица, один сервер; шардирование — много серверов.
- Пул: `инстансы × пул ≤ max_connections`; дефолт mysql2 — 10.
- Бэкап: полный + binlog = PITR; проверяй восстановление; реплика не бэкап.
- caching_sha2_password: без TLS нужен RSA-ключ сервера → TLS в проде, `allowPublicKeyRetrieval` только в изолированной сети.
- Диагностика: `SHOW FULL PROCESSLIST`, `SHOW ENGINE INNODB STATUS`, `INNODB_TRX`, `data_lock_waits`, `sys.schema_unused_indexes`.

## Почитать

- [MySQL 8.0 Reference Manual](https://dev.mysql.com/doc/refman/8.0/en/)
- [MySQL — Data Types](https://dev.mysql.com/doc/refman/8.0/en/data-types.html)
- [MySQL — Replication](https://dev.mysql.com/doc/refman/8.0/en/replication.html)
- [MySQL — Caching SHA-2 Pluggable Authentication](https://dev.mysql.com/doc/refman/8.0/en/caching-sha2-pluggable-authentication.html)
- [MySQL — Backup and Recovery](https://dev.mysql.com/doc/refman/8.0/en/backup-and-recovery.html)
- «Designing Data-Intensive Applications», Мартин Клеппман — главы 5 (репликация) и 6 (партиционирование)
