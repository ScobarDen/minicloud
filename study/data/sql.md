# SQL и реляционная модель

Реляционная база — то, во что упирается любой бэкенд: схема, ключи, JOIN-ы, агрегаты, оконные функции. На собеседовании на fullstack почти всегда дают 2–3 SQL-задачи «на листочке» и спрашивают про нормализацию, JOIN-ы и NULL. Все примеры — MySQL 8 на схеме MiniCloud (`users`, `plans`, `servers`, `server_events`).

## Реляционная модель за 5 минут

- **Таблица (table, relation)** — набор строк одной структуры. **Строка (row, tuple)** — одна запись. **Колонка (column, attribute)** — поле с типом.
- **Первичный ключ (primary key, PK)** — колонка (или набор), однозначно идентифицирующая строку. NOT NULL + уникальность. В таблице ровно один.
- **Внешний ключ (foreign key, FK)** — колонка, ссылающаяся на PK другой таблицы. База гарантирует ссылочную целостность (referential integrity): нельзя создать сервер с несуществующим `owner_id`.
- **Уникальный ключ (unique key)** — ещё одно ограничение уникальности, кроме PK. Может содержать NULL (в MySQL — сколько угодно NULL).
- **Потенциальный ключ (candidate key)** — любой набор колонок, который мог бы быть PK. Один выбрали в PK, остальные обычно делают UNIQUE.

### Суррогатный vs натуральный ключ

|             | Суррогатный (surrogate)                                    | Натуральный (natural)                                           |
| ----------- | ---------------------------------------------------------- | --------------------------------------------------------------- |
| Что это     | Искусственный id без бизнес-смысла: `AUTO_INCREMENT`, UUID | Значение из предметной области: e-mail, ИНН, slug               |
| Плюс        | Никогда не меняется, компактный, одинаковый формат везде   | Не нужен лишний столбец, читаемые FK                            |
| Минус       | Нужен отдельный UNIQUE на бизнес-ключ                      | Бизнес-значение может поменяться → каскадное обновление всех FK |
| В MiniCloud | `users.id`, `servers.id`, `server_events.id` (UUID)        | `plans.id` = `'starter'`, `'pro'` — slug, который выбираем сами |

::: tip Как сказать на собесе
«По умолчанию суррогатный ключ плюс UNIQUE на натуральный. Натуральный PK беру только для справочников, где значение реально не меняется — как slug тарифа в MiniCloud.»
:::

### UUID vs AUTO_INCREMENT

В InnoDB таблица физически хранится **в порядке первичного ключа** (кластерный индекс, clustered index, подробно — в [Индексах](/data/indexes)). Отсюда всё следствие:

|                          | `BIGINT AUTO_INCREMENT`                         | UUID v4 в `CHAR(36)` / `VARCHAR(36)`                                           | UUID в `BINARY(16)` / UUID v7                  |
| ------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------- |
| Размер ключа             | 8 байт                                          | 36 символов (до 144 байт в индексе utf8mb4)                                    | 16 байт                                        |
| Порядок вставки          | Монотонный → вставка всегда в конец B+tree      | Случайный → вставка в середину, расщепление страниц (page split), фрагментация | v7/v1 с `UUID_TO_BIN(u, 1)` — почти монотонный |
| Генерация                | Только база (нужен round-trip, чтобы узнать id) | Где угодно: в приложении, на клиенте, офлайн                                   | Где угодно                                     |
| Угадываемость            | `/servers/42` → перебор соседей (IDOR)          | Не угадать                                                                     | Не угадать (v7 раскрывает время создания)      |
| Шардирование/слияние баз | Конфликты id                                    | Без конфликтов                                                                 | Без конфликтов                                 |
| Вторичные индексы        | Хранят 8 байт PK                                | Каждый хранит копию 36-символьного PK                                          | 16 байт                                        |

```sql
-- компромисс: UUID, но компактно и почти по порядку
CREATE TABLE servers_v2 (
  id BINARY(16) NOT NULL DEFAULT (UUID_TO_BIN(UUID(), 1)),
  name VARCHAR(64) NOT NULL,
  PRIMARY KEY (id)
);
SELECT BIN_TO_UUID(id, 1) AS id, name FROM servers_v2;
```

::: warning Подводный камень
MiniCloud хранит UUID v4 в `varchar(36)`: удобно читать глазами, но на миллионах строк это фрагментация кластерного индекса и раздутые вторичные индексы. Для песочницы ок; для прода — `BINARY(16)` или UUID v7.
:::

## Связи между таблицами

- **1:1** — FK + UNIQUE на нём. Пример: `users` → `user_profiles(user_id UNIQUE)`. Часто признак того, что таблицы можно слить, но выносят редко читаемые/тяжёлые поля.
- **1:N** — FK на стороне «многих». `users` 1:N `servers` (`servers.owner_id`), `servers` 1:N `server_events`.
- **M:N** — через **связующую таблицу (junction / join / link table)** с составным PK.

```sql
-- M:N, которого нет в MiniCloud: теги серверов
CREATE TABLE tags (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(32) NOT NULL UNIQUE);
CREATE TABLE server_tags (
  server_id VARCHAR(36) NOT NULL,
  tag_id INT NOT NULL,
  PRIMARY KEY (server_id, tag_id),          -- пара уникальна, заодно индекс для "теги сервера"
  KEY idx_server_tags_tag (tag_id),         -- для "серверы с тегом"
  FOREIGN KEY (server_id) REFERENCES servers (id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id) REFERENCES tags (id) ON DELETE CASCADE
);
```

## ER-диаграмма MiniCloud

Сверено с миграцией [`1733650000000-InitSchema.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/migrations/1733650000000-InitSchema.ts).

```mermaid
erDiagram
  users ||--o{ servers : "owns (owner_id)"
  plans ||--o{ servers : "tariff (plan_id)"
  servers ||--o{ server_events : "history (server_id, ON DELETE CASCADE)"

  users {
    varchar id PK "varchar(36) UUID"
    varchar email UK "uq_users_email"
    varchar password_hash "varchar(100) bcrypt"
    varchar role "customer | support"
    datetime created_at "datetime(3)"
  }
  plans {
    varchar id PK "slug: nano, starter, pro"
    varchar name
    int cpu
    int ram_gb
    int disk_gb
    int price_monthly
  }
  servers {
    varchar id PK "varchar(36) UUID"
    varchar owner_id FK "-> users.id"
    varchar plan_id FK "-> plans.id"
    varchar name
    varchar status "state machine"
    varchar ip "NULL until running"
    varchar idempotency_key "UK with owner_id"
    datetime created_at
    datetime updated_at "ON UPDATE"
  }
  server_events {
    varchar id PK
    varchar server_id FK "-> servers.id"
    varchar from_status "NULL for first event"
    varchar to_status
    varchar actor "user:uuid | worker"
    datetime created_at
  }
```

## Нормализация

**Нормализация (normalization)** — раскладываем данные так, чтобы каждый факт хранился в одном месте. Цель — убрать **аномалии обновления (update anomalies)**: поменял в одном месте, забыл в другом.

| Форма         | Правило простыми словами                                                                  | Нарушение на нашей схеме                                                                    |
| ------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **1НФ (1NF)** | В ячейке одно атомарное значение, нет повторяющихся групп                                 | `servers.tags = 'prod,web,eu'` или колонки `ip1, ip2, ip3`                                  |
| **2НФ (2NF)** | 1НФ + каждый неключевой атрибут зависит от **всего** составного ключа, а не от части      | `server_tags(server_id, tag_id, server_name)` — `server_name` зависит только от `server_id` |
| **3НФ (3NF)** | 2НФ + неключевые атрибуты не зависят от других неключевых (нет транзитивных зависимостей) | `servers.plan_price` — цена зависит от `plan_id`, а не от сервера                           |

Запоминалка: «ключ, весь ключ и ничего кроме ключа» (the key, the whole key, and nothing but the key). Есть ещё НФБК (BCNF), 4НФ, 5НФ — на собесе достаточно знать, что существуют.

### Когда денормализуют

**Денормализация (denormalization)** — сознательное дублирование ради скорости чтения:

- счётчики (`users.servers_count`) вместо `COUNT(*)` на каждом рендере;
- снимок значения на момент события: цена в счёте должна остаться той, что была при выставлении, даже если тариф подорожал — это **не** нарушение 3НФ, это другой факт («цена в момент покупки»);
- read-модели / отчётные таблицы, витрины в ClickHouse.

Цена — нужно синхронизировать копии (в той же транзакции, триггером или событием).

::: tip В MiniCloud
`server_events` хранит `from_status` и `to_status`, хотя «текущий статус» уже есть в `servers.status`. Это не дубль: события — неизменяемый журнал (append-only audit log), а `servers.status` — текущее состояние. Классический пример «состояние + история».
:::

## DDL, DML и компания

| Группа | Расшифровка                  | Команды                                                        |
| ------ | ---------------------------- | -------------------------------------------------------------- |
| DDL    | Data Definition Language     | `CREATE`, `ALTER`, `DROP`, `TRUNCATE`, `RENAME`                |
| DML    | Data Manipulation Language   | `SELECT`, `INSERT`, `UPDATE`, `DELETE`                         |
| DCL    | Data Control Language        | `GRANT`, `REVOKE`                                              |
| TCL    | Transaction Control Language | `START TRANSACTION`/`BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT` |

::: warning Подводный камень
В MySQL DDL вызывает **неявный коммит (implicit commit)**: `ALTER TABLE` посреди транзакции закоммитит всё, что было до него, и откатить миграцию целиком не получится. В PostgreSQL DDL транзакционный. Поэтому миграции в MySQL пишут маленькими и с честным `down()`.
:::

`TRUNCATE` vs `DELETE`: `TRUNCATE` — это DDL (пересоздаёт таблицу, сбрасывает `AUTO_INCREMENT`, не откатывается, не срабатывают триггеры, не работает, если на таблицу ссылаются FK). `DELETE` — построчно, с логами, откатывается.

## SELECT: порядок выполнения

Пишем в одном порядке, база логически выполняет в другом:

```text
FROM / JOIN  →  WHERE  →  GROUP BY  →  HAVING  →  SELECT  →  DISTINCT  →  ORDER BY  →  LIMIT/OFFSET
```

Следствия, которые спрашивают:

- В `WHERE` нельзя использовать алиас из `SELECT` и агрегаты — их ещё нет. Для агрегатов есть `HAVING`.
- В `ORDER BY` алиас из `SELECT` можно.
- Оконные функции считаются после `HAVING`, поэтому фильтровать по ним можно только во внешнем запросе/CTE.

```sql
-- ошибка: Unknown column 'cnt' in 'where clause'
SELECT owner_id, COUNT(*) AS cnt FROM servers WHERE cnt > 1 GROUP BY owner_id;

-- правильно
SELECT owner_id, COUNT(*) AS cnt FROM servers GROUP BY owner_id HAVING cnt > 1 ORDER BY cnt DESC;
```

MySQL разрешает алиас в `HAVING` — это расширение, в стандарте пишут `HAVING COUNT(*) > 1`.

## JOIN-ы

Пусть есть `users` (A) и `servers` (B), связь по `servers.owner_id = users.id`.

| JOIN              | Что возвращает                             | Типичная задача                                                 |
| ----------------- | ------------------------------------------ | --------------------------------------------------------------- |
| `INNER JOIN`      | Только пары, где условие совпало           | Серверы вместе с e-mail владельца                               |
| `LEFT JOIN`       | Все строки A; для B — совпадения или NULL  | Пользователи и их серверы, включая тех, у кого серверов нет     |
| `RIGHT JOIN`      | Зеркало LEFT: все строки B                 | Почти не пишут — переставляют таблицы и делают LEFT             |
| `FULL OUTER JOIN` | Все из A и B                               | **В MySQL нет**, эмулируют `LEFT JOIN ... UNION ... RIGHT JOIN` |
| `CROSS JOIN`      | Декартово произведение, N×M строк          | Сетка «тариф × статус» для отчёта с нулями                      |
| Self join         | Таблица с самой собой под разными алиасами | Пары событий одного сервера, иерархии                           |

```sql
-- INNER: сервер + владелец (ровно как SupportService.searchServers)
SELECT s.id, s.name, u.email
FROM servers s
INNER JOIN users u ON u.id = s.owner_id;

-- LEFT + IS NULL = anti-join: пользователи без серверов
SELECT u.id, u.email
FROM users u
LEFT JOIN servers s ON s.owner_id = u.id
WHERE s.id IS NULL;

-- CROSS: все комбинации тариф × статус, даже без серверов
SELECT p.id AS plan_id, st.status, COUNT(s.id) AS cnt
FROM plans p
CROSS JOIN (SELECT 'running' AS status UNION ALL SELECT 'stopped' UNION ALL SELECT 'failed') st
LEFT JOIN servers s ON s.plan_id = p.id AND s.status = st.status
GROUP BY p.id, st.status;

-- self join: пары соседних событий (проще через LAG, см. ниже)
SELECT e1.server_id, e1.to_status, e2.to_status AS next_status
FROM server_events e1
JOIN server_events e2
  ON e2.server_id = e1.server_id AND e2.from_status = e1.to_status;
```

::: warning Самая частая ошибка с LEFT JOIN
Условие на правую таблицу в `WHERE` превращает LEFT JOIN в INNER: строки с NULL отфильтруются.

```sql
-- НЕ то: пользователи без running-серверов пропадут
SELECT u.email, s.id FROM users u LEFT JOIN servers s ON s.owner_id = u.id WHERE s.status = 'running';
-- то: условие на правую таблицу — в ON
SELECT u.email, s.id FROM users u LEFT JOIN servers s ON s.owner_id = u.id AND s.status = 'running';
```

:::

## Агрегаты, GROUP BY, HAVING

Агрегатные функции (aggregate functions): `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`, `GROUP_CONCAT` (MySQL), `JSON_ARRAYAGG`. Все, кроме `COUNT(*)`, **игнорируют NULL**.

```sql
-- отчёт как в SupportService.statusSummary(): тариф × статус × количество
SELECT p.id AS planId, p.name AS planName, s.status, COUNT(*) AS count
FROM servers s
INNER JOIN plans p ON p.id = s.plan_id
GROUP BY p.id, p.name, s.status
ORDER BY p.id, s.status;

-- то же «в ширину» (pivot) через условную агрегацию
SELECT p.name,
       SUM(s.status = 'running') AS running,   -- в MySQL boolean = 0/1
       SUM(s.status = 'failed')  AS failed,
       COUNT(s.id)               AS total
FROM plans p
LEFT JOIN servers s ON s.plan_id = p.id
GROUP BY p.id, p.name;
```

`ONLY_FULL_GROUP_BY` (включён по умолчанию с MySQL 5.7): в `SELECT` можно только колонки из `GROUP BY`, агрегаты или функционально зависимые от группировки (например, `p.name`, если сгруппировали по PK `p.id`). Старый MySQL молча возвращал «случайное» значение — классический источник багов.

## Подзапросы

**Подзапрос (subquery)** — `SELECT` внутри другого запроса: скалярный (одно значение), в `IN`, в `FROM` (derived table), в `EXISTS`.

**Коррелированный подзапрос (correlated subquery)** ссылается на колонки внешнего запроса и логически выполняется для каждой строки внешнего.

```sql
-- коррелированный: у каждого сервера — время последнего события
SELECT s.id, s.name,
       (SELECT MAX(e.created_at) FROM server_events e WHERE e.server_id = s.id) AS last_event_at
FROM servers s;
```

### Подзапрос vs JOIN

- Современный оптимизатор MySQL 8 часто переписывает `IN (subquery)` в semi-join, а `NOT EXISTS` — в anti-join, так что разница в скорости бывает небольшой. Смотри `EXPLAIN`.
- JOIN, когда нужны колонки обеих таблиц. `EXISTS`, когда нужна проверка «есть хоть одна строка» — он не размножает строки (JOIN 1:N даст дубли).
- Коррелированный подзапрос в `SELECT` на большой выборке — потенциальный N запросов внутри базы; часто лучше JOIN с агрегатом или оконная функция.

### EXISTS vs IN vs NOT IN

```sql
-- пользователи, у которых есть хотя бы один failed-сервер
SELECT u.email FROM users u
WHERE EXISTS (SELECT 1 FROM servers s WHERE s.owner_id = u.id AND s.status = 'failed');

SELECT u.email FROM users u
WHERE u.id IN (SELECT s.owner_id FROM servers s WHERE s.status = 'failed');
```

::: danger NOT IN и NULL
Если подзапрос в `NOT IN` вернёт хотя бы один NULL, результат — **пустой**: `x NOT IN (1, NULL)` = `x <> 1 AND x <> NULL` = `UNKNOWN`. Для «нет связанных строк» пиши `NOT EXISTS` или `LEFT JOIN ... IS NULL`.

```sql
-- серверы, по которым нет ни одного события от worker
SELECT s.id FROM servers s
WHERE NOT EXISTS (SELECT 1 FROM server_events e WHERE e.server_id = s.id AND e.actor = 'worker');
```

:::

## UNION vs UNION ALL

- `UNION` склеивает результаты и **убирает дубликаты** (сортировка/хеширование — дорого).
- `UNION ALL` просто склеивает. Если дублей быть не может или они не мешают — всегда `UNION ALL`.
- Число и типы колонок должны совпадать; имена берутся из первого `SELECT`.

```sql
SELECT id, 'server' AS kind, created_at FROM servers WHERE owner_id = ?
UNION ALL
SELECT id, 'event', created_at FROM server_events WHERE actor = CONCAT('user:', ?)
ORDER BY created_at DESC
LIMIT 50;
```

## Оконные функции

**Оконная функция (window function)** считает значение по «окну» строк, связанных с текущей, **не схлопывая** строки, в отличие от `GROUP BY`. Синтаксис: `fn() OVER (PARTITION BY ... ORDER BY ... [ROWS/RANGE ...])`. В MySQL с версии 8.0.

| Функция                                    | Что делает                                            |
| ------------------------------------------ | ----------------------------------------------------- |
| `ROW_NUMBER()`                             | 1, 2, 3, 4 — уникальный номер в окне                  |
| `RANK()`                                   | 1, 2, 2, 4 — одинаковым одинаковый ранг, с пропусками |
| `DENSE_RANK()`                             | 1, 2, 2, 3 — без пропусков                            |
| `LAG(col, n)` / `LEAD(col, n)`             | Значение из предыдущей / следующей строки окна        |
| `FIRST_VALUE` / `LAST_VALUE` / `NTH_VALUE` | Значение по позиции                                   |
| `SUM/COUNT/AVG(...) OVER (...)`            | Агрегат по окну: накопительные итоги, доли            |
| `NTILE(n)`                                 | Разбивка на n корзин (перцентили)                     |

### Пример: последнее событие каждого сервера

```sql
WITH ranked AS (
  SELECT e.*,
         ROW_NUMBER() OVER (PARTITION BY e.server_id ORDER BY e.created_at DESC, e.id DESC) AS rn
  FROM server_events e
)
SELECT server_id, from_status, to_status, actor, created_at
FROM ranked
WHERE rn = 1;
```

`e.id` в `ORDER BY` — **тай-брейкер (tie-breaker)**: при одинаковом `created_at` (точность — миллисекунды) порядок иначе недетерминирован.

### LAG: сколько сервер провёл в каждом статусе

```sql
SELECT server_id, from_status, to_status, created_at,
       TIMESTAMPDIFF(
         SECOND,
         LAG(created_at) OVER (PARTITION BY server_id ORDER BY created_at),
         created_at
       ) AS seconds_in_prev_status
FROM server_events
ORDER BY server_id, created_at;
```

### SUM OVER: накопительный итог и доля

```sql
SELECT DATE(created_at) AS day,
       COUNT(*) AS created,
       SUM(COUNT(*)) OVER (ORDER BY DATE(created_at)) AS running_total,
       ROUND(100 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS pct_of_all
FROM servers
GROUP BY DATE(created_at);
```

::: warning Подводный камень
Нельзя написать `WHERE ROW_NUMBER() OVER (...) = 1` — окна считаются после `WHERE`. Только через CTE/подзапрос. И помни про рамку по умолчанию: с `ORDER BY` окно — от начала до текущей строки (`RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`), поэтому `LAST_VALUE` без явного `ROWS BETWEEN ... UNBOUNDED FOLLOWING` вернёт текущую строку.
:::

## CTE (WITH)

**Общее табличное выражение (Common Table Expression, CTE)** — именованный подзапрос перед основным запросом. Делает SQL читаемым сверху вниз и позволяет сослаться на результат несколько раз. MySQL 8.0+.

```sql
WITH active AS (
  SELECT owner_id, plan_id FROM servers WHERE status IN ('running', 'stopped')
),
spend AS (
  SELECT a.owner_id, SUM(p.price_monthly) AS monthly
  FROM active a JOIN plans p ON p.id = a.plan_id
  GROUP BY a.owner_id
)
SELECT u.email, s.monthly
FROM spend s JOIN users u ON u.id = s.owner_id
ORDER BY s.monthly DESC;
```

### Рекурсивный CTE

`WITH RECURSIVE`: якорная часть (anchor) + рекурсивная, склеенные `UNION ALL`; останавливается, когда рекурсивная часть не вернула строк. Применение — деревья (категории, комментарии, оргструктура) и генерация последовательностей.

```sql
-- календарь последних 7 дней, чтобы в отчёте были дни с нулём заказов
WITH RECURSIVE days AS (
  SELECT CURDATE() - INTERVAL 6 DAY AS day
  UNION ALL
  SELECT day + INTERVAL 1 DAY FROM days WHERE day < CURDATE()
)
SELECT d.day, COUNT(s.id) AS ordered
FROM days d
LEFT JOIN servers s ON DATE(s.created_at) = d.day
GROUP BY d.day
ORDER BY d.day;

-- дерево: все подчинённые узла (если бы была таблица categories(id, parent_id))
WITH RECURSIVE sub AS (
  SELECT id, parent_id, 0 AS depth FROM categories WHERE id = 1
  UNION ALL
  SELECT c.id, c.parent_id, sub.depth + 1 FROM categories c JOIN sub ON c.parent_id = sub.id
)
SELECT * FROM sub;
```

Лимит глубины — `cte_max_recursion_depth` (по умолчанию 1000), защищает от бесконечной рекурсии.

## NULL: трёхзначная логика

NULL — «значение неизвестно». Любое сравнение с NULL даёт `UNKNOWN`, а `WHERE` пропускает только `TRUE`.

| Выражение                         | Результат                                      |
| --------------------------------- | ---------------------------------------------- |
| `NULL = NULL`                     | `NULL` (UNKNOWN), не TRUE                      |
| `NULL IS NULL`                    | `TRUE`                                         |
| `NULL <=> NULL`                   | `TRUE` — NULL-safe равенство, MySQL-специфика  |
| `NULL + 1`, `CONCAT('a', NULL)`   | `NULL`                                         |
| `TRUE OR NULL` / `FALSE AND NULL` | `TRUE` / `FALSE`                               |
| `COUNT(*)`                        | Считает строки, включая NULL                   |
| `COUNT(col)`                      | Считает не-NULL значения `col`                 |
| `AVG(col)`                        | Среднее по не-NULL (NULL не превращается в 0!) |

```sql
SELECT COUNT(*) AS all_servers,
       COUNT(ip) AS with_ip,                       -- у pending/failed ip IS NULL
       COUNT(DISTINCT owner_id) AS owners
FROM servers;

SELECT name, COALESCE(ip, '—') AS ip FROM servers;  -- первое не-NULL
SELECT IFNULL(ip, 'n/a'), NULLIF(name, '') FROM servers;
```

В MiniCloud NULL несёт смысл: `server_events.from_status IS NULL` — первое событие (создание), `servers.ip IS NULL` — IP ещё не выдан или освобождён при удалении, `servers.idempotency_key IS NULL` — заказ без ключа. Последнее важно для UNIQUE: несколько NULL не конфликтуют.

## UPSERT в MySQL

**Upsert** — «вставь, а если такой ключ уже есть — обнови». Срабатывает на конфликт по PK или любому UNIQUE.

```sql
-- MySQL 8.0.19+: алиас новой строки вместо устаревшего VALUES(col)
INSERT INTO plans (id, name, cpu, ram_gb, disk_gb, price_monthly)
VALUES ('nano', 'Nano', 1, 1, 10, 3) AS new
ON DUPLICATE KEY UPDATE
  name = new.name,
  price_monthly = new.price_monthly;

-- просто пропустить дубликат (осторожно: глушит и другие ошибки до warning)
INSERT IGNORE INTO plans (id, name, cpu, ram_gb, disk_gb, price_monthly)
VALUES ('nano', 'Nano', 1, 1, 10, 3);
```

| Вариант                              | Поведение                     | Подводный камень                                                                                                                                             |
| ------------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `INSERT ... ON DUPLICATE KEY UPDATE` | Обновляет существующую строку | `affectedRows`: 1 — вставка, 2 — обновление, 0 — ничего не поменялось; при нескольких UNIQUE может обновить «не ту» строку; тратит значение `AUTO_INCREMENT` |
| `INSERT IGNORE`                      | Молча пропускает              | Превращает в warning и другие ошибки (обрезку строк, NULL в NOT NULL)                                                                                        |
| `REPLACE INTO`                       | DELETE + INSERT               | Новая строка: срабатывают `ON DELETE CASCADE` у детей, теряются неуказанные колонки                                                                          |

PostgreSQL-аналог — `INSERT ... ON CONFLICT (cols) DO UPDATE`. В TypeORM — `repository.upsert(entity, ['id'])`.

## Soft delete

**Мягкое удаление (soft delete)** — строку не удаляют, а помечают: `deleted_at DATETIME NULL` или статус.

- Плюсы: можно восстановить, сохраняется история и ссылки (FK не ломаются), аудит.
- Минусы: **каждый** запрос должен фильтровать удалённые (легко забыть), UNIQUE мешает пересоздать запись с тем же e-mail (решения: включить `deleted_at` в уникальный ключ или генерируемую колонку), таблица растёт, GDPR требует реального удаления персональных данных.

```sql
ALTER TABLE users ADD COLUMN deleted_at DATETIME(3) NULL;
UPDATE users SET deleted_at = NOW(3) WHERE id = ?;
SELECT * FROM users WHERE deleted_at IS NULL;
```

В MiniCloud роль soft delete играет статус `deleted`: строка сервера остаётся вместе с историей, а [`ServersService.list()`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) прячет такие серверы от клиента условием `status: Not('deleted')` прямо в запросе — «фильтр живёт в запросе, поэтому ни один путь не может о нём забыть». TypeORM умеет и встроенный вариант: `@DeleteDateColumn` + `softDelete()`, тогда `find` сам добавляет `deleted_at IS NULL`.

## SQL-задачи с собеседований

Все — на схеме MiniCloud. Сначала попробуй сам, потом открывай.

::: details 1. Пользователи без серверов

```sql
SELECT u.id, u.email
FROM users u
WHERE NOT EXISTS (SELECT 1 FROM servers s WHERE s.owner_id = u.id);
-- или LEFT JOIN servers s ON s.owner_id = u.id WHERE s.id IS NULL
```

Не пиши `NOT IN (SELECT owner_id ...)` — сломается, если в подзапросе окажется NULL.
:::

::: details 2. Топ-3 тарифа по числу активных серверов

```sql
SELECT p.id, p.name, COUNT(s.id) AS active
FROM plans p
LEFT JOIN servers s ON s.plan_id = p.id AND s.status IN ('running', 'stopped')
GROUP BY p.id, p.name
ORDER BY active DESC, p.id
LIMIT 3;
```

`COUNT(s.id)`, а не `COUNT(*)`: иначе тариф без серверов получит 1 (строка с NULL). Если нужно «с учётом ничьих» — `DENSE_RANK() ... WHERE rnk <= 3`.
:::

::: details 3. Второй по дороговизне тариф (аналог «второй максимальной зарплаты»)

```sql
-- вариант 1: подзапрос
SELECT MAX(price_monthly) FROM plans
WHERE price_monthly < (SELECT MAX(price_monthly) FROM plans);

-- вариант 2: DISTINCT + OFFSET (вернёт пустоту, если такого нет)
SELECT DISTINCT price_monthly FROM plans ORDER BY price_monthly DESC LIMIT 1 OFFSET 1;

-- вариант 3: N-й в общем виде, со всеми тарифами этой цены
SELECT * FROM (
  SELECT p.*, DENSE_RANK() OVER (ORDER BY price_monthly DESC) AS rnk FROM plans p
) t WHERE rnk = 2;
```

Спросят про ничьи: `DENSE_RANK`, а не `ROW_NUMBER`. Вариант 1 вернёт NULL, если второго нет — часто именно это и просят.
:::

::: details 4. Найти дубликаты: одинаковые имена серверов у одного владельца

```sql
SELECT owner_id, name, COUNT(*) AS cnt
FROM servers
WHERE status <> 'deleted'
GROUP BY owner_id, name
HAVING COUNT(*) > 1;
```

:::

::: details 5. Удалить дубликаты, оставив самый старый

```sql
DELETE s FROM servers s
JOIN (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY owner_id, name ORDER BY created_at, id) AS rn
  FROM servers
) d ON d.id = s.id
WHERE d.rn > 1;
```

В MySQL нельзя в `DELETE` читать ту же таблицу прямым подзапросом в `WHERE` (ошибка 1093) — оборачивают в derived table, как выше. Потом — UNIQUE, чтобы дубли не вернулись.
:::

::: details 6. Отчёт по статусам (как в support.service.ts) с нулями

```sql
SELECT p.id AS plan_id, st.status, COUNT(s.id) AS cnt
FROM plans p
CROSS JOIN (SELECT DISTINCT status FROM servers) st
LEFT JOIN servers s ON s.plan_id = p.id AND s.status = st.status
GROUP BY p.id, st.status
ORDER BY p.id, st.status;
```

Оригинальный `statusSummary()` делает INNER JOIN + GROUP BY и комбинации с нулём не возвращает — это нормально для UI, но на собесе спросят «а как показать нули?» → CROSS JOIN со справочником.
:::

::: details 7. Последний сервер каждого пользователя (greatest-n-per-group)

```sql
SELECT * FROM (
  SELECT s.*, ROW_NUMBER() OVER (PARTITION BY owner_id ORDER BY created_at DESC, id DESC) AS rn
  FROM servers s
) t WHERE rn = 1;

-- до MySQL 8: через коррелированный подзапрос
SELECT s.* FROM servers s
WHERE s.created_at = (SELECT MAX(s2.created_at) FROM servers s2 WHERE s2.owner_id = s.owner_id);
```

:::

::: details 8. Серверы, зависшие в pending дольше 10 минут

```sql
SELECT id, owner_id, created_at
FROM servers
WHERE status = 'pending' AND created_at < NOW(3) - INTERVAL 10 MINUTE;
```

Это не абстрактная задача: в MiniCloud коммит и публикация в RabbitMQ — две операции (ADR-0001), и сервер может навсегда застрять в `pending`. Такой запрос — основа «подметальщика» (sweeper), который перепубликует команды. Использует `idx_servers_status`. Оговорка: `created_at` пишется в UTC, `NOW()` должен быть в той же зоне сессии.
:::

::: details 9. Средняя длительность provisioning по тарифам

```sql
WITH durations AS (
  SELECT e.server_id,
         TIMESTAMPDIFF(MICROSECOND,
           LAG(e.created_at) OVER (PARTITION BY e.server_id ORDER BY e.created_at), e.created_at
         ) / 1e6 AS sec,
         e.from_status, e.to_status
  FROM server_events e
)
SELECT s.plan_id, ROUND(AVG(d.sec), 2) AS avg_sec, COUNT(*) AS samples
FROM durations d JOIN servers s ON s.id = d.server_id
WHERE d.from_status = 'provisioning' AND d.to_status = 'running'
GROUP BY s.plan_id;
```

:::

::: details 10. Ежемесячная выручка по клиенту и его доля

```sql
SELECT u.email,
       SUM(p.price_monthly) AS monthly,
       ROUND(100 * SUM(p.price_monthly) / SUM(SUM(p.price_monthly)) OVER (), 1) AS share_pct
FROM servers s
JOIN plans p ON p.id = s.plan_id
JOIN users u ON u.id = s.owner_id
WHERE s.status IN ('running', 'stopped', 'starting', 'stopping')
GROUP BY u.id, u.email
ORDER BY monthly DESC;
```

`SUM(SUM(...)) OVER ()` — оконная функция над результатом группировки: общий итог без второго запроса.
:::

::: details 11. Пользователи, у которых есть серверы на каждом тарифе (реляционное деление)

```sql
SELECT s.owner_id
FROM servers s
GROUP BY s.owner_id
HAVING COUNT(DISTINCT s.plan_id) = (SELECT COUNT(*) FROM plans);
```

:::

::: details 12. Доля failed по тарифу

```sql
SELECT plan_id,
       COUNT(*) AS total,
       ROUND(100 * AVG(status = 'failed'), 1) AS failed_pct
FROM servers
GROUP BY plan_id;
```

`AVG(boolean)` в MySQL = доля TRUE. В PostgreSQL пришлось бы `AVG((status = 'failed')::int)` или `COUNT(*) FILTER (WHERE ...)`.
:::

::: details 13. Серверы, у которых история не сходится с текущим статусом

```sql
WITH last AS (
  SELECT server_id, to_status,
         ROW_NUMBER() OVER (PARTITION BY server_id ORDER BY created_at DESC, id DESC) AS rn
  FROM server_events
)
SELECT s.id, s.status, l.to_status AS last_event_status
FROM servers s
LEFT JOIN last l ON l.server_id = s.id AND l.rn = 1
WHERE l.to_status IS NULL OR l.to_status <> s.status;
```

Проверка инварианта «статус и последнее событие пишутся в одной транзакции». Пустой результат — транзакции работают.
:::

## В MiniCloud

- [`1733650000000-InitSchema.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/migrations/1733650000000-InitSchema.ts) — вся схема чистым DDL: 4 таблицы, PK, FK с `ON DELETE CASCADE` для событий, UNIQUE `(owner_id, idempotency_key)`, индексы. `down()` удаляет таблицы в обратном порядке из-за FK.
- [`support.service.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/support/support.service.ts) — `statusSummary()`: INNER JOIN + GROUP BY по трём колонкам + `COUNT(*)`; `searchServers()`: JOIN с `users` для поиска по e-mail владельца, `LIKE` с параметрами.
- [`servers.service.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) — `history()` выбирает события по `server_id` с сортировкой по `created_at`, `list()` — soft delete через статус.
- [`seed.ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/database/seed.ts) — демо-данные в одной транзакции, идемпотентно (пропускает, если тарифы уже есть).

::: tip Как рассказать
«Схема — четыре таблицы: пользователи, тарифы, серверы и журнал смен статуса. Серверы — состояние, `server_events` — append-only история, обе пишутся в одной транзакции. Тарифы — справочник с натуральным ключом-slug, остальное — UUID. Для поддержки сделал отчёт тариф × статус на GROUP BY.»
:::

Что бы улучшил: UUID в `BINARY(16)`/v7 вместо `varchar(36)`; `deleted_at` вместо статуса, если нужно восстанавливать; CHECK на допустимые статусы.

## Вопросы на собеседовании

::: details Что такое первичный и внешний ключ? Можно ли без FK?
PK однозначно идентифицирует строку: уникален и NOT NULL, в InnoDB ещё и определяет физический порядок хранения. FK — ссылка на PK другой таблицы, база не даст сослаться на несуществующую строку или удалить родителя с детьми (если не задан CASCADE/SET NULL). Без FK можно — так часто делают при шардировании и в высоконагруженных системах (FK стоит проверки и блокировок на каждую вставку), но тогда целостность держит код и фоновые проверки.
:::

::: details Суррогатный или натуральный ключ?
Обычно суррогатный: он не меняется и компактен, а на натуральный вешают UNIQUE. Натуральный — для неизменяемых справочников (коды валют, slug тарифа). Минус натурального — смена значения тянет обновление всех ссылок.
:::

::: details UUID или AUTO_INCREMENT в MySQL?
AUTO_INCREMENT компактен и монотонен — идеален для кластерного индекса InnoDB. UUID генерируется где угодно и не угадывается, но v4 случайный: вставки в середину B+tree, page split, раздутые вторичные индексы, особенно если хранить строкой. Компромисс — `BINARY(16)` и упорядоченный UUID (v7 или `UUID_TO_BIN(uuid, 1)`).
:::

::: details Объясни 1НФ, 2НФ, 3НФ.
1НФ — атомарные значения, без списков в ячейке. 2НФ — неключевые поля зависят от всего составного ключа, а не от его части. 3НФ — неключевые поля не зависят друг от друга, только от ключа. Коротко: «ключ, весь ключ и ничего кроме ключа». Цель — один факт в одном месте, без аномалий обновления.
:::

::: details Когда денормализуют?
Когда чтение важнее записи и JOIN/агрегаты на каждый запрос слишком дороги: счётчики, кэш-колонки, отчётные витрины. Ещё — когда хранят снимок на момент события (цена в счёте). Платим синхронизацией копий.
:::

::: details В каком порядке выполняется SELECT?
FROM/JOIN → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT. Поэтому в WHERE нет алиасов и агрегатов, а в ORDER BY алиасы есть. Оконные функции — после HAVING.
:::

::: details Чем WHERE отличается от HAVING?
WHERE фильтрует строки до группировки и не видит агрегатов. HAVING фильтрует группы после GROUP BY. Всё, что можно отфильтровать в WHERE, фильтруй там — меньше строк попадёт в группировку.
:::

::: details Виды JOIN и разница LEFT vs INNER?
INNER — только совпадения; LEFT — все строки левой, у правой NULL, если пары нет; RIGHT — зеркально; CROSS — декартово произведение; FULL OUTER в MySQL нет, эмулируют через UNION. Ловушка: условие на правую таблицу в WHERE превращает LEFT в INNER — его надо переносить в ON.
:::

::: details EXISTS vs IN, почему опасен NOT IN?
IN сравнивает со списком значений, EXISTS проверяет, что подзапрос вернул хоть одну строку, и останавливается на первой. В MySQL 8 оба обычно превращаются в semi-join. NOT IN с NULL в подзапросе возвращает пустоту из-за трёхзначной логики — для «нет связанных» используют NOT EXISTS.
:::

::: details Что такое коррелированный подзапрос?
Подзапрос, ссылающийся на колонки внешнего запроса, логически выполняется для каждой строки снаружи. Удобен, но на больших выборках может быть медленным — часто переписывают в JOIN с GROUP BY или оконную функцию.
:::

::: details UNION vs UNION ALL?
UNION убирает дубликаты (дополнительная сортировка/хеширование), UNION ALL — нет и быстрее. По умолчанию UNION ALL, если дедупликация не нужна.
:::

::: details Что такое оконные функции и чем они отличаются от GROUP BY?
GROUP BY схлопывает группу в одну строку, оконная функция считает агрегат или ранг по окну, оставляя все строки. Классика: последнее событие каждого сервера через `ROW_NUMBER() OVER (PARTITION BY server_id ORDER BY created_at DESC)` и фильтр `rn = 1` во внешнем запросе.
:::

::: details ROW_NUMBER vs RANK vs DENSE_RANK?
На значениях 100, 90, 90, 80: ROW_NUMBER даст 1,2,3,4; RANK — 1,2,2,4; DENSE_RANK — 1,2,2,3. Для «N-й максимальной» с ничьими — DENSE_RANK.
:::

::: details Что такое CTE и рекурсивный CTE?
Именованный подзапрос в WITH: читаемость и переиспользование в одном запросе. Рекурсивный — якорь UNION ALL рекурсивная часть, которая ссылается на сам CTE; используется для деревьев и генерации рядов (календарь для отчёта с нулями).
:::

::: details Чему равно NULL = NULL? COUNT(*) vs COUNT(col)?
NULL (UNKNOWN), а WHERE пропускает только TRUE — поэтому `IS NULL`. В MySQL есть `<=>` — NULL-safe сравнение. `COUNT(*)` считает строки, `COUNT(col)` — не-NULL значения колонки; все агрегаты, кроме `COUNT(*)`, пропускают NULL.
:::

::: details Как сделать upsert в MySQL?
`INSERT ... ON DUPLICATE KEY UPDATE` — срабатывает на конфликт по PK или UNIQUE. Есть ещё `INSERT IGNORE` (глушит ошибки) и `REPLACE` (delete + insert, опасно с каскадами). В Postgres — `ON CONFLICT DO UPDATE`.
:::

::: details Soft delete: плюсы и минусы?
Можно восстановить, история и FK целы. Но каждый запрос обязан фильтровать удалённые, UNIQUE мешает пересоздать запись, таблица растёт, а персональные данные всё равно надо реально удалять по закону. В MiniCloud это статус `deleted`, фильтр — в запросе сервиса.
:::

::: details DELETE vs TRUNCATE vs DROP?
DELETE — DML, построчно, с WHERE, откатывается. TRUNCATE — DDL, очищает всю таблицу пересозданием, сбрасывает AUTO_INCREMENT, в MySQL не откатывается и не работает при ссылающихся FK. DROP удаляет таблицу целиком со схемой.
:::

## Шпаргалка

- PK = уникальный + NOT NULL, один на таблицу; в InnoDB — порядок хранения. FK = ссылочная целостность.
- По умолчанию: суррогатный PK + UNIQUE на бизнес-ключ. UUID v4 строкой — фрагментация; лучше `BINARY(16)`/v7.
- 1:N — FK у «многих»; M:N — junction table с составным PK; 1:1 — FK + UNIQUE.
- 1НФ атомарность, 2НФ весь ключ, 3НФ ничего кроме ключа. Денормализуют ради чтения.
- Порядок: FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY → LIMIT.
- Условие на правую таблицу LEFT JOIN — в ON. FULL OUTER JOIN в MySQL нет.
- NOT IN + NULL = пусто → NOT EXISTS.
- UNION ALL по умолчанию.
- Окна: `ROW_NUMBER() OVER (PARTITION BY ... ORDER BY ...)`, фильтр по ним — снаружи. Тай-брейкер по id.
- CTE и окна — MySQL 8.0+. Рекурсивный CTE — деревья и календари.
- `NULL = NULL` → NULL; `<=>` — NULL-safe; `COUNT(col)` пропускает NULL.
- Upsert: `INSERT ... AS new ON DUPLICATE KEY UPDATE col = new.col`.
- DDL в MySQL делает неявный COMMIT.

## Почитать

- [MySQL 8.0 Reference Manual — SQL Statements](https://dev.mysql.com/doc/refman/8.0/en/sql-statements.html)
- [MySQL — Window Functions](https://dev.mysql.com/doc/refman/8.0/en/window-functions.html)
- [MySQL — WITH (Common Table Expressions)](https://dev.mysql.com/doc/refman/8.0/en/with.html)
- [Use The Index, Luke](https://use-the-index-luke.com/)
- «Designing Data-Intensive Applications», Мартин Клеппман — главы 2 и 3
- [roadmap.sh — SQL](https://roadmap.sh/sql)
