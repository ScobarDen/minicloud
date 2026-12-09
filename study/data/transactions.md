# Транзакции, изоляция и блокировки

Транзакции — то, что отличает «работает на моём ноутбуке» от «работает под нагрузкой»: гонки двух кликов, двойные заказы, deadlock-и. На собеседовании спросят ACID, уровни изоляции и аномалии, MVCC, `SELECT ... FOR UPDATE`, оптимистичные блокировки и как жить с брокером сообщений рядом с базой. В MiniCloud всё это есть в живом коде — разберём построчно.

## ACID

**Транзакция (transaction)** — группа операций, которая выполняется как одно целое.

| Буква                                 | Что значит простыми словами                                                                             | Чем обеспечивается в InnoDB                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **A — атомарность (atomicity)**       | Всё или ничего. Упали на середине — откат, как будто ничего не было                                     | Undo log: при ROLLBACK изменения отматываются                                                    |
| **C — согласованность (consistency)** | Транзакция переводит базу из одного корректного состояния в другое: PK, FK, UNIQUE, CHECK соблюдены     | Ограничения схемы + логика приложения (это единственная буква, за которую частично отвечаешь ты) |
| **I — изоляция (isolation)**          | Параллельные транзакции не видят «полуфабрикаты» друг друга — насколько строго, задаёт уровень изоляции | MVCC + блокировки                                                                                |
| **D — долговечность (durability)**    | После COMMIT данные переживут падение сервера                                                           | Redo log + `innodb_flush_log_at_trx_commit=1` (fsync на каждый коммит)                           |

Аналогия: перевод денег. Списать с одного счёта и зачислить на другой — либо обе операции, либо ни одной (A); сумма денег в системе не меняется (C); никто не видит момент, когда деньги «в воздухе» (I); после «Перевод выполнен» деньги не исчезнут при перезагрузке банка (D).

## Autocommit, BEGIN, COMMIT, ROLLBACK, SAVEPOINT

По умолчанию в MySQL `autocommit = 1`: **каждый оператор — отдельная транзакция**, коммитится сразу.

```sql
START TRANSACTION;              -- или BEGIN
UPDATE servers SET status = 'stopping' WHERE id = 'a1' AND status = 'running';
INSERT INTO server_events (id, server_id, from_status, to_status, actor)
VALUES (UUID(), 'a1', 'running', 'stopping', 'user:42');
COMMIT;                         -- или ROLLBACK, чтобы отменить оба
```

**Точка сохранения (savepoint)** — частичный откат внутри транзакции:

```sql
START TRANSACTION;
INSERT INTO users (id, email, password_hash) VALUES (UUID(), 'a@x.io', '...');
SAVEPOINT before_servers;
INSERT INTO servers (...) VALUES (...);   -- что-то пошло не так
ROLLBACK TO SAVEPOINT before_servers;     -- пользователь остался, сервер отменён
COMMIT;
```

TypeORM использует savepoint-ы для **вложенных транзакций**: `manager.transaction()` внутри транзакции открывает `SAVEPOINT typeorm_1`.

::: warning Подводные камни

- DDL (`ALTER TABLE`, `CREATE INDEX`) делает неявный COMMIT — нельзя «откатить миграцию вместе с данными».
- Ошибка оператора **не откатывает транзакцию** в MySQL автоматически: упал один `INSERT` (дубль ключа) — предыдущие изменения ещё в транзакции, решать тебе. Исключение — deadlock: InnoDB откатывает транзакцию целиком.
- Таймаут ожидания блокировки (`ER_LOCK_WAIT_TIMEOUT`, 1205) по умолчанию откатывает **только оператор**, а не транзакцию (`innodb_rollback_on_timeout=OFF`).
  :::

## Аномалии параллельного доступа

Ниже T1 и T2 — две транзакции, время идёт сверху вниз.

### Грязное чтение (dirty read)

Читаем незакоммиченные данные чужой транзакции, которые потом откатятся.

| T1                                                  | T2                                                     |
| --------------------------------------------------- | ------------------------------------------------------ |
| `UPDATE servers SET status='running' WHERE id='a1'` |                                                        |
|                                                     | `SELECT status FROM servers WHERE id='a1'` → `running` |
| `ROLLBACK`                                          |                                                        |
|                                                     | Показали клиенту `running`, которого никогда не было   |

### Неповторяющееся чтение (non-repeatable read)

Одна и та же строка, прочитанная дважды в одной транзакции, вернула разные значения.

| T1                                                    | T2                                                         |
| ----------------------------------------------------- | ---------------------------------------------------------- |
| `SELECT price_monthly FROM plans WHERE id='pro'` → 20 |                                                            |
|                                                       | `UPDATE plans SET price_monthly=25 WHERE id='pro'; COMMIT` |
| `SELECT price_monthly FROM plans WHERE id='pro'` → 25 |                                                            |

### Фантомное чтение (phantom read)

Повторный запрос **по условию** вернул новые строки, которые кто-то вставил.

| T1                                                     | T2                                                    |
| ------------------------------------------------------ | ----------------------------------------------------- |
| `SELECT COUNT(*) FROM servers WHERE owner_id='u1'` → 3 |                                                       |
|                                                        | `INSERT INTO servers (... owner_id='u1' ...); COMMIT` |
| `SELECT COUNT(*) FROM servers WHERE owner_id='u1'` → 4 |                                                       |

### Потерянное обновление (lost update)

Обе транзакции читают, считают новое значение в коде и пишут — второе перезаписывает первое.

| T1                                     | T2                                                                    |
| -------------------------------------- | --------------------------------------------------------------------- |
| `SELECT status` → `running`            |                                                                       |
|                                        | `SELECT status` → `running`                                           |
| `UPDATE servers SET status='stopping'` |                                                                       |
| `COMMIT`                               |                                                                       |
|                                        | `UPDATE servers SET status='deleting'` (ждёт блокировку, потом пишет) |
|                                        | `COMMIT` — «stop» потерян, история врёт                               |

::: danger Важно для MySQL
InnoDB на REPEATABLE READ **не защищает** от lost update в схеме «SELECT → посчитали в коде → UPDATE»: `UPDATE` читает последнюю закоммиченную версию и спокойно её перезаписывает. PostgreSQL на REPEATABLE READ в такой ситуации бросает ошибку сериализации, MySQL — нет. Защита — атомарный `UPDATE ... SET x = x + 1`, compare-and-set в `WHERE` или `SELECT ... FOR UPDATE`.
:::

### Перекос записи (write skew)

Две транзакции читают **пересекающийся набор**, проверяют инвариант и пишут **в разные строки**. Каждая по отдельности корректна, вместе — инвариант нарушен.

Пример: «у клиента не больше 5 серверов».

| T1                                                   | T2                                                       |
| ---------------------------------------------------- | -------------------------------------------------------- |
| `SELECT COUNT(*) ... WHERE owner_id='u1'` → 4, можно |                                                          |
|                                                      | `SELECT COUNT(*) ... WHERE owner_id='u1'` → 4, можно     |
| `INSERT INTO servers ...; COMMIT`                    |                                                          |
|                                                      | `INSERT INTO servers ...; COMMIT` → у клиента 6 серверов |

Блокировки строк не помогают — конфликтующей строки нет. Лечится SERIALIZABLE, блокировкой «общей» строки (`SELECT ... FROM users WHERE id='u1' FOR UPDATE` в обеих транзакциях) или ограничением в схеме.

## Уровни изоляции

| Уровень                             | Dirty read | Non-repeatable read | Phantom                                                                   | Lost update (read-modify-write) | Write skew |
| ----------------------------------- | ---------- | ------------------- | ------------------------------------------------------------------------- | ------------------------------- | ---------- |
| READ UNCOMMITTED                    | возможен   | возможен            | возможен                                                                  | возможен                        | возможен   |
| READ COMMITTED                      | нет        | возможен            | возможен                                                                  | возможен                        | возможен   |
| REPEATABLE READ (**дефолт InnoDB**) | нет        | нет                 | нет для обычных SELECT (снапшот); для блокирующих чтений — next-key locks | **возможен**                    | возможен   |
| SERIALIZABLE                        | нет        | нет                 | нет                                                                       | нет                             | нет        |

- По стандарту SQL на REPEATABLE READ фантомы допустимы, но InnoDB их в основном убирает: обычный SELECT читает снапшот, а блокирующий — ставит next-key locks.
- В InnoDB SERIALIZABLE = REPEATABLE READ, где все обычные `SELECT` внутри транзакции неявно становятся `FOR SHARE`. Больше блокировок и deadlock-ов.
- PostgreSQL по умолчанию — READ COMMITTED, MySQL — REPEATABLE READ. Частый вопрос.

```sql
SELECT @@transaction_isolation;                          -- REPEATABLE-READ
SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED;  -- для сессии
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;            -- только для следующей транзакции
```

```ts
await dataSource.transaction('READ COMMITTED', async (manager) => {
  // ...
});
```

## MVCC простыми словами

**MVCC (Multi-Version Concurrency Control, многоверсионное управление параллельным доступом)**: читатели не блокируют писателей, писатели не блокируют читателей.

- Каждая строка хранит id транзакции, которая её последней изменила, и указатель на предыдущую версию в **undo log**.
- При чтении транзакция берёт **снимок (snapshot, read view)** — список транзакций, которые на тот момент ещё не закоммичены. Если версия строки «слишком новая», InnoDB идёт по цепочке undo назад до видимой версии.
- REPEATABLE READ: снимок создаётся при **первом чтении** в транзакции и живёт до конца → повторные чтения стабильны.
- READ COMMITTED: новый снимок на **каждый оператор** → видны свежие коммиты.

Две разновидности чтения:

- **Согласованное (consistent, snapshot) чтение** — обычный `SELECT`: читает снимок, ничего не блокирует.
- **Текущее (current, locking) чтение** — `UPDATE`, `DELETE`, `INSERT ... SELECT`, `SELECT ... FOR UPDATE/FOR SHARE`: читает **последнюю закоммиченную** версию и ставит блокировки. Именно поэтому compare-and-set через `UPDATE ... WHERE status = ?` работает даже на REPEATABLE READ.

::: warning Длинные транзакции
Пока жива старая транзакция со снимком, InnoDB не может очистить (purge) старые версии из undo log — растёт `History list length` в `SHOW ENGINE INNODB STATUS`, чтение замедляется. Никогда не держи транзакцию открытой во время HTTP-вызова, ожидания пользователя или публикации в брокер.
:::

## Блокировки в InnoDB

| Блокировка            | Что делает                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Shared (S)**        | Разделяемая, «читаю, не меняйте». Совместима с другими S                                                           |
| **Exclusive (X)**     | Исключительная, «пишу». Несовместима ни с чем                                                                      |
| **Intention (IS/IX)** | На уровне таблицы: «внутри будут S/X на строках». Нужны, чтобы `LOCK TABLES`/DDL быстро поняли, что таблица занята |
| **Record lock**       | Блокировка конкретной записи **индекса**                                                                           |
| **Gap lock**          | Блокировка «промежутка» между записями индекса — запрещает вставку в него                                          |
| **Next-key lock**     | Record + gap перед ней. Дефолт для блокирующих чтений на REPEATABLE READ, защищает от фантомов                     |
| **Insert intention**  | Особый gap lock при INSERT: вставки в разные места одного промежутка не мешают друг другу                          |

- InnoDB блокирует **строки (row-level locking)**, точнее — записи индекса. Если блокирующий запрос идёт без индекса, блокируются **все просмотренные строки** — фактически вся таблица.
- На READ COMMITTED gap locks почти не используются — меньше deadlock-ов, но возможны фантомы при блокирующих чтениях.
- Вставка в дочернюю таблицу с FK ставит S-блокировку на родительскую строку (проверка существования).

### SELECT ... FOR UPDATE / FOR SHARE

```sql
START TRANSACTION;
SELECT status FROM servers WHERE id = 'a1' FOR UPDATE;  -- X на строку: остальные ждут
-- проверяем в коде, можно ли перейти
UPDATE servers SET status = 'stopping' WHERE id = 'a1';
COMMIT;

SELECT * FROM plans WHERE id = 'pro' FOR SHARE;   -- S: читать можно, менять нельзя (раньше LOCK IN SHARE MODE)
```

### NOWAIT и SKIP LOCKED (MySQL 8.0+)

```sql
SELECT * FROM servers WHERE id = 'a1' FOR UPDATE NOWAIT;   -- занято → сразу ошибка 3572, не ждём

-- очередь задач в таблице: каждый воркер берёт свои строки, не толкаясь
START TRANSACTION;
SELECT id FROM outbox
WHERE published_at IS NULL
ORDER BY id
LIMIT 10
FOR UPDATE SKIP LOCKED;
-- публикуем, помечаем published_at
COMMIT;
```

`SKIP LOCKED` — основа паттерна «таблица как очередь» и relay для transactional outbox с несколькими экземплярами.

## Deadlock

**Взаимная блокировка (deadlock)** — T1 ждёт блокировку, которую держит T2, а T2 ждёт ту, что держит T1.

| T1                                              | T2                                                             |
| ----------------------------------------------- | -------------------------------------------------------------- |
| `UPDATE servers SET ... WHERE id='a'` → X(a)    |                                                                |
|                                                 | `UPDATE servers SET ... WHERE id='b'` → X(b)                   |
| `UPDATE servers SET ... WHERE id='b'` → ждёт T2 |                                                                |
|                                                 | `UPDATE servers SET ... WHERE id='a'` → ждёт T1 → **deadlock** |

InnoDB строит граф ожиданий (wait-for graph), находит цикл и откатывает **одну** транзакцию — ту, что дешевле откатить (изменила меньше строк). Она получает `ER_LOCK_DEADLOCK` (1213, «Deadlock found when trying to get lock; try restarting transaction»). Последний deadlock виден в `SHOW ENGINE INNODB STATUS` → секция `LATEST DETECTED DEADLOCK`; все — с `innodb_print_all_deadlocks=ON` в error log.

### Классика: «проверить и вставить» с FOR UPDATE

| T1                                                                                    | T2                                                        |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `SELECT ... WHERE owner_id='u1' AND idempotency_key='k' FOR UPDATE` → пусто, gap lock |                                                           |
|                                                                                       | Тот же SELECT → пусто, gap lock (gap locks совместимы!)   |
| `INSERT ... ('u1','k')` → insert intention ждёт gap lock T2                           |                                                           |
|                                                                                       | `INSERT ... ('u1','k')` → ждёт gap lock T1 → **deadlock** |

Поэтому для «создать, если нет» лучше UNIQUE + обработка `ER_DUP_ENTRY` (или `INSERT ... ON DUPLICATE KEY UPDATE`), чем `SELECT ... FOR UPDATE` по несуществующей строке. Ровно так сделано в MiniCloud.

### Как избегать

1. **Единый порядок блокировок**: всегда блокируй строки в одном порядке (например, по возрастанию id).
2. **Короткие транзакции**: никаких сетевых вызовов и ожиданий внутри.
3. **Индексы под блокирующие запросы**: без индекса блокируется всё просмотренное.
4. **READ COMMITTED**, если фантомы не страшны: меньше gap locks.
5. **Retry**: deadlock — нормальная ситуация под нагрузкой, а не баг. Транзакцию повторяют целиком.

```ts
async function withDeadlockRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const code = (e as { driverError?: { code?: string } }).driverError?.code;
      const retriable = code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT';
      if (!retriable || i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, 20 * 2 ** i + Math.random() * 20));
    }
  }
}

await withDeadlockRetry(() =>
  dataSource.transaction(async (m) => {
    /* ... */
  }),
);
```

## Оптимистичная vs пессимистичная блокировка

**Пессимистичная (pessimistic locking)**: «конфликт вероятен — заблокирую заранее». `SELECT ... FOR UPDATE`, остальные ждут.

**Оптимистичная (optimistic locking)**: «конфликт редок — не блокирую, но при записи проверю, что никто не успел поменять». Если успел — ошибка/повтор.

Два способа оптимистичной проверки:

```sql
-- 1. Колонка версии (version column)
UPDATE servers SET name = 'web-2', version = version + 1
WHERE id = 'a1' AND version = 7;          -- affectedRows = 0 → кто-то обновил раньше

-- 2. Compare-and-set по бизнес-полю (как в MiniCloud)
UPDATE servers SET status = 'stopping'
WHERE id = 'a1' AND status = 'running';   -- affectedRows = 0 → статус уже не тот
```

|                                 | Оптимистичная                                                               | Пессимистичная                                                                |
| ------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Механизм                        | Проверка версии/значения в `WHERE` при записи                               | `SELECT ... FOR UPDATE` до записи                                             |
| Блокирует на время «думания»    | Нет                                                                         | Да, строку держит до COMMIT                                                   |
| Когда конфликт                  | Ошибка → 409 клиенту или retry                                              | Ждём освобождения                                                             |
| Хорошо, когда                   | Конфликты редки, чтение долгое (форма открыта минутами), HTTP без состояния | Конфликты часты, критичная секция короткая (списание баланса, резерв остатка) |
| Риски                           | Много повторов при высокой конкуренции                                      | Deadlock-и, ожидания, просадка throughput                                     |
| Переживает границу HTTP-запроса | Да (версия едет на клиент в ETag/поле)                                      | Нет: держать транзакцию между запросами нельзя                                |

::: tip Как сказать на собесе
«По умолчанию оптимистично: compare-and-set в `WHERE` и проверка affectedRows. Пессимистично — только для короткой критичной секции с высокой конкуренцией, и тогда с единым порядком блокировок и retry на deadlock.»
:::

TypeORM: `@VersionColumn` только **увеличивает** число при `save()`, но сам не проверяет его при обновлении. Проверку делаешь сам (`update({ id, version }, ...)` и `affected`) или через `findOne({ where: { id }, lock: { mode: 'optimistic', version } })`. Пессимистичная — `lock: { mode: 'pessimistic_write' }` в транзакции.

## Разбор MiniCloud: transition()

[`servers.service.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) — каждая смена статуса из api:

```ts
private async transition(server: ServerEntity, to: ServerStatus, actor: string): Promise<void> {
  const from = server.status;
  assertTransition(from, to);                       // 1

  await this.dataSource.transaction(async (manager) => {   // 2
    const result = await manager.update(
      ServerEntity,
      { id: server.id, status: from },              // 3
      { status: to },
    );
    if (!result.affected) {                         // 4
      throw new ConflictException('Server status changed meanwhile, reload and try again');
    }
    await manager.save(manager.create(ServerEventEntity, {   // 5
      serverId: server.id, fromStatus: from, toStatus: to, actor,
    }));
  });

  server.status = to;
  this.announce(server, from);                      // 6
}
```

1. **Машина состояний** из `@minicloud/contracts` проверяет переход по статусу, прочитанному **без блокировки** (`getVisible` → `findOneBy`). Он мог устареть — это нормально, следующий шаг это поймает. Невалидный переход → `InvalidStatusTransitionError` → 409 через глобальный фильтр.
2. **Транзакция** через `dataSource.transaction`: внутри все запросы идут через `manager` — один connection, один `START TRANSACTION`. Ошибка внутри колбэка → TypeORM делает ROLLBACK и пробрасывает её.
3. **Compare-and-set**: `UPDATE servers SET status = ?, updated_at = ... WHERE id = ? AND status = ?`. Это текущее чтение: берётся последняя закоммиченная версия строки и X-блокировка по PK. Если параллельно второй запрос делает тот же UPDATE, он **ждёт** блокировку, а после коммита первого перепроверяет `WHERE` — статус уже другой, 0 строк.
4. **affectedRows = 0** → кто-то успел раньше (worker, вторая вкладка, двойной клик) → `ConflictException` (409) и откат. Без статуса в `WHERE` оба клика «stop» прошли бы `assertTransition` и записали бы два события `running → stopping`. Нюанс: mysql2 по умолчанию шлёт флаг `FOUND_ROWS`, поэтому `affected` — число **найденных** строк, а не реально изменённых; здесь это одно и то же, потому что `to !== from`.
5. **Событие в той же транзакции**: статус и запись истории коммитятся вместе или не коммитятся вовсе. Инвариант «у каждого изменения статуса есть событие» держит атомарность, а не дисциплина.
6. **Публикация в RabbitMQ после коммита** — вне транзакции. Об этом ниже (dual write).

В воркере ([`server-command.handler.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.handler.ts)) тот же приём, но `affected = 0` — не ошибка, а `return false`: «другая доставка захватила сервер раньше». Это делает консьюмер **идемпотентным**: RabbitMQ доставляет at-least-once, дубликат команды `provision` упрётся в compare-and-set и будет пропущен. Шаг `pending → provisioning` работает как «захват» (claim) задачи без `SELECT ... FOR UPDATE`.

::: tip Как рассказать
«Смена статуса — оптимистичная блокировка через compare-and-set: `UPDATE ... WHERE id = ? AND status = ?`, и если затронуто ноль строк — значит, кто-то успел раньше, отдаю 409. Статус и событие истории пишутся в одной транзакции. Тот же приём делает воркер идемпотентным к повторным доставкам.»
:::

## Разбор MiniCloud: order() и гонка двух заказов

```ts
async order(user: JwtPayload, dto: CreateServerDto, idempotencyKey?: string) {
  const ownerId = user.sub;
  if (idempotencyKey) {
    const existing = await this.servers.findOneBy({ ownerId, idempotencyKey });  // A
    if (existing) return existing;
  }
  await this.plans.getById(dto.planId);                                           // B

  let server: ServerEntity;
  try {
    server = await this.dataSource.transaction(async (manager) => {               // C
      const created = await manager.save(manager.create(ServerEntity, { /* status: 'pending', idempotencyKey */ }));
      await manager.save(manager.create(ServerEventEntity, { serverId: created.id, fromStatus: null, toStatus: 'pending', /* ... */ }));
      return created;
    });
  } catch (error) {
    if (idempotencyKey && isDuplicateKey(error)) {                                 // D
      return this.servers.findOneByOrFail({ ownerId, idempotencyKey });
    }
    throw error;
  }

  this.rabbit.publishCommand('provision', server.id, actorOf(user));              // E
  this.announce(server, null);
  return server;
}
```

- **A — быстрый путь идемпотентности.** Клиент отвалился по таймауту и повторил запрос с тем же `Idempotency-Key` — получит уже созданный сервер. Чтение без блокировки, вне транзакции.
- **B — проверка тарифа** ради понятной 404. FK `fk_servers_plan` всё равно не дал бы вставить несуществующий тариф (`ER_NO_REFERENCED_ROW_2`), но ошибка была бы уродливой.
- **C — сервер и первое событие в одной транзакции.** Не бывает сервера без события `created`.
- **D — последняя линия обороны.** Два параллельных запроса с одним ключом оба прошли шаг A (там пусто). Оба делают INSERT. Уникальный индекс `uq_servers_owner_idempotency (owner_id, idempotency_key)` пропускает только одну вставку: вторая **ждёт** блокировку на ключе, пока первая не закоммитится, и получает `ER_DUP_ENTRY` (1062). TypeORM откатывает транзакцию проигравшего, код ловит ошибку и возвращает сервер победителя. Если бы первая откатилась — вторая бы успешно вставилась.

| Запрос 1                                         | Запрос 2                            |
| ------------------------------------------------ | ----------------------------------- |
| A: `SELECT` → пусто                              |                                     |
|                                                  | A: `SELECT` → пусто                 |
| C: `INSERT servers (u1, k)` — блокировка на ключ |                                     |
|                                                  | C: `INSERT servers (u1, k)` → ждёт  |
| C: `INSERT server_events`, `COMMIT`              |                                     |
|                                                  | → `ER_DUP_ENTRY`, ROLLBACK          |
| E: publish `provision`, 202                      | D: `SELECT` → сервер запроса 1, 202 |

Почему не `SELECT ... FOR UPDATE` в шаге A: по несуществующей строке он ставит gap lock, а два gap lock-а совместимы — получили бы классический deadlock «проверить и вставить» (см. выше). UNIQUE + обработка дубля проще и надёжнее.

::: warning Что бы улучшил

- Тот же ключ с **другим телом** (другой тариф) сейчас молча вернёт первый сервер. Правильнее хранить хеш тела запроса и при несовпадении отвечать 422 — так делают платёжные API.
- Ключи живут вечно; в проде их хранят ограниченное время (сутки) в отдельной таблице или Redis.
  :::

## Распределённые транзакции

Как только данные в двух системах (две базы, база + брокер, база + внешний API), обычная транзакция не помогает.

### Почему 2PC плохо

**Двухфазный коммит (two-phase commit, 2PC)**: координатор просит всех участников «подготовиться» (prepare), и если все ответили «да» — «коммитьте». MySQL умеет XA-транзакции.

- Блокирующий протокол: участник после prepare держит блокировки, пока координатор не скажет решение. Упал координатор — участники висят.
- Задержка = самый медленный участник, доступность = произведение доступностей.
- Брокеры (RabbitMQ, Kafka) и HTTP-API в XA обычно не участвуют.

### Saga

**Сага (saga)** — цепочка локальных транзакций, у каждой есть **компенсирующее действие (compensating transaction)**. Упал шаг 3 — выполняем компенсации шагов 2 и 1. Хореография (сервисы реагируют на события друг друга) или оркестрация (центральный координатор). Изоляции нет — промежуточные состояния видны, поэтому вводят статусы вроде `pending`.

MiniCloud — по сути маленькая сага в стиле хореографии: api фиксирует `pending`, воркер переводит в `provisioning → running` или `failed`, а «компенсация» — retry от поддержки или удаление.

### Dual write и transactional outbox

**Проблема двойной записи (dual write)**: пишем в базу и публикуем в брокер — две операции без общей транзакции.

| Порядок                                   | Что может сломаться                                                                |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| Сначала publish, потом COMMIT             | Сообщение ушло, а транзакция откатилась → воркер обрабатывает сервер, которого нет |
| Сначала COMMIT, потом publish (MiniCloud) | Процесс умер между ними → сервер навсегда в `pending`                              |

MiniCloud честно выбирает второй вариант и фиксирует дыру в [ADR-0001](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0001-async-provisioning-via-queue.md): «если процесс умрёт между ними, сервер навсегда останется в `pending`». Стандартное решение — **transactional outbox**:

```sql
CREATE TABLE outbox (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  routing_key VARCHAR(64) NOT NULL,
  payload JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  published_at DATETIME(3) NULL,
  KEY idx_outbox_unpublished (published_at, id)
);
```

```ts
await dataSource.transaction(async (manager) => {
  const server = await manager.save(manager.create(ServerEntity, {/* ... */}));
  await manager.save(manager.create(ServerEventEntity, {/* ... */}));
  await manager.insert(OutboxEntity, {
    routingKey: 'server.provision',
    payload: { serverId: server.id, actor },
  });
});
// отдельный relay: SELECT ... WHERE published_at IS NULL ... FOR UPDATE SKIP LOCKED → publish → published_at = NOW()
```

Сообщение и данные коммитятся атомарно, relay публикует at-least-once — консьюмер обязан быть идемпотентным (в MiniCloud он уже такой). Альтернатива relay — CDC через binlog (Debezium). Подробно — в [Надёжности доставки](/messaging/reliability).

Пока outbox нет, страховка — «подметальщик» (sweeper): периодически находит серверы в `pending` старше N минут и перепубликует `provision`. Безопасно благодаря идемпотентному воркеру.

## В MiniCloud

- [`servers.service.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) — `order()`: транзакция «сервер + событие», идемпотентность через UNIQUE и `ER_DUP_ENTRY`; `transition()`: compare-and-set + событие в одной транзакции, 409 при конфликте.
- [`server-command.handler.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.handler.ts) — тот же compare-and-set в воркере, `affected = 0` → пропустить дубликат.
- [`seed.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/seed.ts) — все демо-данные в одной транзакции: упал посередине — база пустая, перезапуск начнёт заново.
- [ADR-0001](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0001-async-provisioning-via-queue.md) — сознательно принятая дыра dual write и путь к outbox.
- Пессимистичных блокировок (`FOR UPDATE`) и `@VersionColumn` в проекте нет: compare-and-set по статусу полностью закрывает задачу.

## Вопросы на собеседовании

::: details Расскажи про ACID.
Атомарность — всё или ничего, обеспечивается undo log. Согласованность — после транзакции соблюдены все ограничения. Изоляция — параллельные транзакции не мешают друг другу в пределах выбранного уровня, это MVCC и блокировки. Долговечность — после COMMIT данные не потеряются, это redo log с fsync.
:::

::: details Какие уровни изоляции есть и какой по умолчанию в MySQL?
READ UNCOMMITTED, READ COMMITTED, REPEATABLE READ, SERIALIZABLE. В InnoDB по умолчанию REPEATABLE READ, в PostgreSQL — READ COMMITTED. Чем выше уровень, тем меньше аномалий и больше блокировок/конфликтов.
:::

::: details Какие аномалии бывают?
Dirty read — видим незакоммиченное. Non-repeatable read — строка поменялась между двумя чтениями. Phantom — по тому же условию появились новые строки. Lost update — одно обновление перезаписало другое. Write skew — две транзакции по отдельности соблюдают инвариант, а вместе нарушают, записывая в разные строки.
:::

::: details Защищает ли REPEATABLE READ в MySQL от lost update?
Нет, если делать «прочитал SELECT-ом, посчитал в коде, записал». UPDATE в InnoDB — текущее чтение и перезапишет чужое изменение. Нужен атомарный UPDATE (`x = x + 1`), compare-and-set в WHERE или `SELECT ... FOR UPDATE`. PostgreSQL на RR в таком случае бросает ошибку сериализации.
:::

::: details Что такое MVCC?
Многоверсионность: у строки есть цепочка старых версий в undo log, и каждая транзакция читает версию, видимую в её снимке. Читатели не блокируют писателей и наоборот. На REPEATABLE READ снимок берётся при первом чтении, на READ COMMITTED — на каждый оператор.
:::

::: details Чем consistent read отличается от locking read?
Обычный SELECT читает снимок MVCC и ничего не блокирует. UPDATE, DELETE и SELECT FOR UPDATE/FOR SHARE читают последнюю закоммиченную версию и ставят блокировки. Поэтому в одной транзакции SELECT и UPDATE могут «видеть» разные данные.
:::

::: details Что такое gap lock и next-key lock?
Gap lock блокирует промежуток между записями индекса, запрещая вставки в него. Next-key — запись плюс промежуток перед ней, дефолт для блокирующих чтений на REPEATABLE READ — так InnoDB защищается от фантомов. Побочный эффект — неожиданные deadlock-и при вставках.
:::

::: details FOR UPDATE vs FOR SHARE, SKIP LOCKED, NOWAIT?
FOR UPDATE — эксклюзивная блокировка строк до конца транзакции. FOR SHARE — разделяемая: читать другим можно, менять нельзя. NOWAIT — не ждать, сразу ошибка. SKIP LOCKED — пропустить занятые строки; используется для очередей в таблице и outbox relay с несколькими воркерами.
:::

::: details Что такое deadlock и как с ним бороться?
Две транзакции ждут блокировки друг друга. InnoDB находит цикл и откатывает одну с ошибкой 1213. Бороться: единый порядок блокировок, короткие транзакции, индексы под блокирующие запросы, READ COMMITTED где можно, и обязательно retry всей транзакции — deadlock под нагрузкой норма.
:::

::: details Оптимистичная или пессимистичная блокировка?
Оптимистичная — без блокировок, при записи проверяем версию или ожидаемое значение в WHERE, affectedRows 0 — конфликт. Хороша при редких конфликтах и в веб-сценариях, где пользователь долго думает. Пессимистичная — SELECT FOR UPDATE, когда конфликты частые и секция короткая. В MiniCloud — оптимистичная через compare-and-set по статусу.
:::

::: details Как в MiniCloud защищены смены статуса от гонок?
`UPDATE servers SET status = :to WHERE id = :id AND status = :from` в транзакции вместе с INSERT события. Если affectedRows 0 — статус успели поменять, api отдаёт 409, воркер пропускает команду как дубликат. Параллельный UPDATE ждёт блокировку строки и после коммита первого перепроверяет WHERE.
:::

::: details Как не создать два сервера при двойном клике / ретрае?
Заголовок Idempotency-Key и уникальный индекс `(owner_id, idempotency_key)`. Сначала ищем существующий — быстрый путь. Если два запроса проскочили одновременно, второй INSERT получит ER_DUP_ENTRY, и мы вернём сервер победителя. Проверка в коде без UNIQUE от гонки не защищает.
:::

::: details Почему для «создать, если нет» не SELECT FOR UPDATE?
По несуществующей строке FOR UPDATE ставит gap lock, а gap lock-и разных транзакций совместимы. Обе проходят проверку, обе пытаются вставить и ждут друг друга — deadlock. UNIQUE + обработка дубля или INSERT ON DUPLICATE KEY UPDATE решают задачу атомарно.
:::

::: details Почему не используют 2PC между сервисами?
Блокирующий протокол: участники держат блокировки, пока координатор не примет решение, падение координатора всё вешает. Задержка и доступность хуже, брокеры и HTTP-сервисы в нём обычно не участвуют. Вместо него — саги с компенсациями и outbox.
:::

::: details Что такое проблема dual write и transactional outbox?
Запись в базу и публикация в брокер — две операции, между ними процесс может упасть: либо сообщение без данных, либо данные без сообщения. Outbox: сообщение пишется в таблицу в той же транзакции, отдельный relay публикует и помечает отправленным. Доставка at-least-once, поэтому консьюмер идемпотентный. В MiniCloud дыра описана в ADR-0001 и закрыта бы outbox-ом.
:::

::: details Можно ли делать HTTP-запрос или publish внутри транзакции?
Нельзя без крайней нужды: транзакция держит блокировки и снимок, пока ждёт сеть, — растут ожидания, deadlock-и и undo log. И это не даёт атомарности: внешний вызов не откатится вместе с транзакцией. В MiniCloud публикация идёт после коммита.
:::

## Шпаргалка

- ACID: undo log (A), ограничения (C), MVCC + блокировки (I), redo log + fsync (D).
- `autocommit=1` по умолчанию; DDL — неявный COMMIT; ошибка оператора не откатывает транзакцию, deadlock — откатывает.
- Аномалии: dirty, non-repeatable, phantom, lost update, write skew.
- InnoDB по умолчанию REPEATABLE READ; Postgres — READ COMMITTED.
- RR в MySQL не спасает от lost update в read-modify-write → CAS в WHERE или FOR UPDATE.
- MVCC: снимок при первом чтении (RR) / на каждый оператор (RC). UPDATE/FOR UPDATE — текущее чтение.
- Gap/next-key locks → защита от фантомов и источник deadlock-ов.
- Deadlock: 1213, жертва откатывается целиком → retry. Порядок блокировок, короткие транзакции.
- Оптимистично: `UPDATE ... WHERE id = ? AND status|version = ?` + `affectedRows`. Пессимистично: `FOR UPDATE`.
- «Создать, если нет» → UNIQUE + `ER_DUP_ENTRY`, не FOR UPDATE.
- SKIP LOCKED — очередь в таблице / outbox relay.
- Dual write → transactional outbox (или CDC) + идемпотентный консьюмер. 2PC — нет; саги — да.

## Почитать

- [MySQL — InnoDB Locking and Transaction Model](https://dev.mysql.com/doc/refman/8.0/en/innodb-locking-transaction-model.html)
- [MySQL — Transaction Isolation Levels](https://dev.mysql.com/doc/refman/8.0/en/innodb-transaction-isolation-levels.html)
- [MySQL — Deadlocks in InnoDB](https://dev.mysql.com/doc/refman/8.0/en/innodb-deadlocks.html)
- [TypeORM — документация (раздел Transactions)](https://typeorm.io/)
- «Designing Data-Intensive Applications», Мартин Клеппман — глава 7 «Транзакции» и глава 9
- [System Design Primer](https://github.com/donnemartin/system-design-primer)
