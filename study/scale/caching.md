# Кэширование

Уровни кэша, стратегии, инвалидация, вытеснение, cache stampede, HTTP-кэш и Redis. Кэш — первый ответ на «как ускорить» и частая тема вопросов с подвохом: «а как вы его инвалидируете?».

## Зачем и где

Кэш (cache) — быстрая копия данных ближе к потребителю. Экономит задержку, нагрузку на источник и деньги. Цена — данные могут быть устаревшими (stale), а система сложнее.

Уровни, от клиента к данным:

| Уровень               | Что кэширует                       | Чем управляется                                   |
| --------------------- | ---------------------------------- | ------------------------------------------------- |
| Браузер               | Статика, ответы API                | `Cache-Control`, `ETag`, Service Worker           |
| Клиентская библиотека | Данные запросов в памяти SPA       | TanStack Query, Pinia, Apollo                     |
| CDN                   | Статика, публичные страницы, медиа | `Cache-Control: s-maxage`, правила CDN, purge API |
| Reverse proxy         | Ответы бэкенда                     | nginx `proxy_cache`, Varnish                      |
| Приложение in-memory  | Горячие справочники в процессе     | `Map`, `lru-cache`, `@nestjs/cache-manager`       |
| Распределённый кэш    | Общие данные для всех инстансов    | Redis, Memcached                                  |
| БД                    | Страницы данных и индексов в RAM   | InnoDB buffer pool (`innodb_buffer_pool_size`)    |

::: warning In-memory при N инстансах
Локальный кэш у каждого инстанса свой: после инвалидации на одном остальные продолжают отдавать старое. Либо короткий TTL, либо рассылка инвалидации через pub/sub, либо распределённый кэш.
:::

## Стратегии

### Cache-aside (lazy loading)

Приложение само смотрит в кэш; промах — читает из БД и кладёт в кэш. Самая популярная.

```ts
async getPlans(): Promise<Plan[]> {
  const cached = await this.redis.get('plans:v1');
  if (cached) return JSON.parse(cached);
  const plans = await this.plansRepo.find({ order: { priceMonthly: 'ASC' } });
  await this.redis.set('plans:v1', JSON.stringify(plans), 'EX', 300);
  return plans;
}
```

Плюсы: кэшируется только то, что читают; падение кэша не ломает систему. Минусы: первый запрос медленный; между записью в БД и инвалидацией возможны устаревшие данные.

### Read-through

То же, но логику промаха выполняет сам кэш/библиотека (loader). Код приложения проще: `cache.get(key, loader)`.

### Write-through

Запись идёт в кэш и синхронно в БД. Кэш всегда свежий, но запись медленнее, а в кэш попадает то, что могут никогда не прочитать.

### Write-behind (write-back)

Запись в кэш, а в БД — асинхронно, пачками. Очень быстрая запись, но при падении кэша данные теряются. Для счётчиков, метрик, аналитики — допустимо, для денег — нет.

| Стратегия     | Чтение                     | Запись              | Риск                     |
| ------------- | -------------------------- | ------------------- | ------------------------ |
| Cache-aside   | Приложение: кэш → БД → кэш | В БД + удалить ключ | Устаревание в окне гонки |
| Read-through  | Кэш сам грузит             | —                   | Как cache-aside          |
| Write-through | Из кэша                    | Кэш и БД синхронно  | Медленная запись         |
| Write-behind  | Из кэша                    | Кэш, БД потом       | Потеря данных            |

## Инвалидация

«В информатике есть только две сложные вещи: инвалидация кэша и придумывание имён» — Фил Карлтон.

Способы:

- **TTL** — данные живут N секунд. Просто, предсказуемо; устаревание ограничено TTL.
- **Явное удаление при записи** — `DEL key` после изменения в БД. Порядок: **сначала БД, потом удалить ключ** (не обновлять — удалять: обновление из двух параллельных записей может положить в кэш старое значение).
- **Версионирование ключей** — `plans:v2`; смена версии мгновенно делает старое неактуальным, старое умрёт по TTL.
- **Событийная инвалидация** — сервис-владелец публикует событие «изменилось», подписчики удаляют свои ключи (через RabbitMQ fanout или Redis pub/sub).

::: warning Гонка cache-aside
Читатель A промахнулся и прочитал из БД старое значение → писатель B обновил БД и удалил ключ → A положил старое в кэш. Окно маленькое, но есть. Лечится коротким TTL как страховкой, отложенным повторным удалением (delayed double delete) или версиями.
:::

Всегда ставь TTL, даже при явной инвалидации: это страховка от забытого `DEL`.

## Вытеснение (eviction)

Когда память кэша кончилась, что-то надо выкинуть:

- **LRU (Least Recently Used)** — выкинуть то, что дольше всего не трогали. Стандарт.
- **LFU (Least Frequently Used)** — выкинуть то, что реже всего используют. Лучше при стабильно популярных ключах.
- **FIFO** — самое старое по вставке.
- **TTL-based** — сначала с ближайшим истечением.

В Redis — `maxmemory` + `maxmemory-policy`: `allkeys-lru`, `allkeys-lfu`, `volatile-lru` (только ключи с TTL), `noeviction` (ошибка при записи — для Redis как хранилища/брокера).

### LRU на Map

`Map` в JS хранит порядок вставки: удалить и вставить заново — значит переместить в конец. Первый ключ — самый давний.

```ts
class LRUCache<K, V> {
  private readonly map = new Map<K, V>();

  constructor(private readonly capacity: number) {}

  get(key: K): V | undefined {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key)!;
    this.map.delete(key);
    this.map.set(key, value); // теперь самый свежий
    return value;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.capacity) {
      const oldest = this.map.keys().next().value as K;
      this.map.delete(oldest);
    }
  }
}
```

Все операции O(1). Классическая реализация без `Map` — хеш-таблица + двусвязный список. В проде — пакет `lru-cache` (с TTL и лимитом по размеру).

## Cache stampede

Давка кэша (cache stampede, dogpile, thundering herd): популярный ключ истёк, и тысяча запросов одновременно промахиваются и идут в БД за одним и тем же. БД ложится.

Лечение:

1. **Блокировка / single-flight** — только один запрос пересчитывает, остальные ждут его результат.

```ts
const inflight = new Map<string, Promise<unknown>>();

async function singleFlight<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const p = load().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
```

Это защищает в пределах процесса; между инстансами — блокировка в Redis (`SET lock:key 1 NX PX 5000`).

2. **Раннее (вероятностное) обновление** — пересчитывать до истечения: фоновое обновление за N секунд до TTL или probabilistic early expiration (чем ближе к истечению, тем выше шанс, что очередной запрос пересчитает).
3. **Stale-while-revalidate** — отдавать устаревшее, параллельно обновляя.
4. **Jitter в TTL** — `ttl = 300 + random(0, 60)`, чтобы ключи, положенные одновременно, не истекали одновременно.

Родственные проблемы: **cache penetration** — запросы несуществующих ключей всегда идут в БД (лечится кэшированием «пустого» ответа или Bloom-фильтром); **hot key** — один ключ перегружает узел Redis (локальный кэш поверх, репликация ключа).

## HTTP-кэш

Заголовок `Cache-Control` ответа:

| Директива                  | Смысл                                                                            |
| -------------------------- | -------------------------------------------------------------------------------- |
| `max-age=N`                | Свежо N секунд для всех кэшей                                                    |
| `s-maxage=N`               | То же, но для общих кэшей (CDN, прокси)                                          |
| `public` / `private`       | Можно ли хранить в общих кэшах; `private` — только браузер (персональные данные) |
| `no-cache`                 | Хранить можно, но перед использованием перепроверять (revalidate)                |
| `no-store`                 | Не хранить вообще (токены, банковские данные)                                    |
| `immutable`                | Не перепроверять до истечения (файлы с хешем в имени)                            |
| `stale-while-revalidate=N` | Можно отдавать устаревшее N секунд, обновляя в фоне                              |

Условные запросы (conditional requests):

- Сервер отдаёт `ETag: "abc123"` (хеш содержимого) или `Last-Modified`.
- Браузер при перепроверке шлёт `If-None-Match: "abc123"` / `If-Modified-Since`.
- Не изменилось — `304 Not Modified` без тела.

```ts
@Get()
async list(@Res({ passthrough: true }) res: Response) {
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=60');
  return this.plans.list();
}
```

Express по умолчанию сам ставит слабый `ETag` на ответы и отвечает 304 при совпадении `If-None-Match`.

::: danger Не кэшируй персональные ответы публично
`Cache-Control: public` на `GET /servers` — и CDN отдаст список серверов одного клиента другому. Для ответов с авторизацией — `private, no-cache` или `no-store`, либо `Vary: Authorization`.
:::

## Redis

Redis — in-memory хранилище структур данных с однопоточным выполнением команд (каждая команда атомарна), персистентностью (RDB-снимки, AOF-журнал) и репликацией.

### Типы данных

| Тип               | Команды                                          | Для чего                                                          |
| ----------------- | ------------------------------------------------ | ----------------------------------------------------------------- |
| String            | `GET`, `SET key v EX 60 NX`, `INCR`, `MGET`      | Кэш, счётчики, флаги, блокировки                                  |
| Hash              | `HSET`, `HGET`, `HGETALL`, `HINCRBY`             | Объект с полями (профиль, корзина)                                |
| List              | `LPUSH`, `RPOP`, `BRPOP`, `LRANGE`               | Простые очереди, последние N событий                              |
| Set               | `SADD`, `SISMEMBER`, `SINTER`                    | Уникальные значения, теги, «кто онлайн»                           |
| Sorted set (zset) | `ZADD`, `ZRANGE ... WITHSCORES`, `ZRANGEBYSCORE` | Рейтинги, sliding window rate limit, отложенные задачи по времени |
| Stream            | `XADD`, `XREADGROUP`, `XACK`                     | Лог событий с consumer groups                                     |

Плюс bitmap, HyperLogLog (приблизительный подсчёт уникальных), geo, JSON (модуль).

### TTL

```bash
SET session:42 "{...}" EX 900   # жить 15 минут
EXPIRE key 60
TTL key                          # сколько осталось, -1 без TTL, -2 нет ключа
PERSIST key                      # убрать TTL
```

### Pub/sub

`PUBLISH channel msg` / `SUBSCRIBE channel` — доставка всем подписанным **прямо сейчас**, без хранения: кто не был подключён, тот пропустил. Для инвалидации локальных кэшей и уведомлений между инстансами — ок, для надёжной доставки — Streams или брокер.

### Атомарность и INCR

Каждая команда атомарна, поэтому `INCR` — безопасный счётчик без гонок при любом числе инстансов. Несколько команд атомарно — `MULTI`/`EXEC` (транзакция без отката) или **Lua-скрипт** (`EVAL`), который выполняется целиком без вмешательства.

```ts
// atomically: инкремент + TTL только при первом инкременте
const script = `
  local c = redis.call('INCR', KEYS[1])
  if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
  return c`;
const count = await redis.eval(script, 1, `rl:${userId}`, 60_000);
```

### Распределённая блокировка

```ts
const token = randomUUID();
const ok = await redis.set('lock:report', token, 'PX', 30_000, 'NX'); // только если нет
if (ok) {
  try {
    await buildReport();
  } finally {
    // удалить, только если блокировка всё ещё наша
    await redis.eval(
      `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end`,
      1,
      'lock:report',
      token,
    );
  }
}
```

Проблемы:

- **Истечение во время работы**: GC-пауза или долгий запрос — TTL истёк, блокировку взял другой, работают двое. Лечится продлением (watchdog) и **fencing token** — монотонным номером, который проверяет хранилище при записи.
- **Отказ Redis / failover**: асинхронная реплика могла не получить ключ — два владельца. Redlock (кворум из N независимых Redis) спорен (критика Клеппмана).
- Вывод: Redis-блокировка годится для **эффективности** (не делать работу дважды), но не для **корректности**. Для корректности — блокировки в БД (`SELECT ... FOR UPDATE`, уникальные индексы), etcd/ZooKeeper, идемпотентность.

### Redis как брокер для BullMQ

BullMQ хранит задачи в Redis (lists, zsets, streams, Lua-скрипты): delayed jobs, retry с backoff, приоритеты, rate limit, повторяющиеся задачи. Для Redis под BullMQ обязательно `maxmemory-policy noeviction` — иначе Redis выкинет задачи. В NestJS — `@nestjs/bullmq`.

```ts
await queue.add(
  'provision',
  { serverId },
  { attempts: 3, backoff: { type: 'exponential', delay: 1000 } },
);
```

## Что бы кэшировал в MiniCloud

Честно: кэша в бэкенде MiniCloud сейчас нет. Кандидат номер один — **тарифы, `GET /api/v1/plans`**:

- Публичные, одинаковые для всех, читаются на каждой загрузке главной сайта (Nuxt SSR) и в форме заказа панели.
- Меняются только через миграции/seed — в `PlansService` нет методов записи.

План:

1. HTTP: `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600` на `GET /plans` — браузер, nginx и CDN будут отдавать сами.
2. Приложение: in-memory кэш на инстанс с TTL 5 минут (данных мало, Redis не нужен) — или `@nestjs/cache-manager` с `CacheInterceptor` на контроллере.
3. Инвалидация: тарифы меняются только деплоем миграции, а деплой перезапускает процессы — in-memory кэш очищается сам. Если появится админка тарифов — версионированный ключ (`plans:v{n}`) в Redis + событие `plans.changed` в fanout для сброса локальных кэшей.
4. `getById(planId)` при заказе тоже можно брать из того же кэша.

```ts
@Injectable()
export class PlansService {
  private cache?: { value: PlanEntity[]; expiresAt: number };

  async list(): Promise<PlanEntity[]> {
    if (this.cache && this.cache.expiresAt > Date.now()) return this.cache.value;
    const value = await this.plans.find({ order: { priceMonthly: 'ASC' } });
    this.cache = { value, expiresAt: Date.now() + 300_000 };
    return value;
  }
}
```

Что **не** кэшировать: статусы серверов — они быстро меняются, для их свежести уже есть SSE; персональные списки — только `private`.

## Кэш на фронте

В SPA кэш запросов держит библиотека: TanStack Query хранит ответы по `queryKey`. `staleTime` — сколько данные считаются свежими (не перезапрашиваются), `gcTime` — сколько неиспользуемые данные живут в памяти. Инвалидация — `queryClient.invalidateQueries({ queryKey })` после мутации. В консоли поддержки MiniCloud после ретрая инвалидируются `['server', id]` и `['support', 'servers']`. Подробно — [Состояние и данные на фронте](/frontend/state-and-data).

Статика: nginx панели отдаёт `/assets/` с `Cache-Control: public, immutable` и `expires 1y` — Vite кладёт хеш в имя файла, новая сборка = новые имена.

## В MiniCloud

- [plans.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/plans/plans.service.ts) и [plans.controller.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/plans/plans.controller.ts) — публичный прайс-лист только на чтение, идеальный кандидат на кэш (сейчас каждый запрос идёт в MySQL).
- [apps/panel/nginx.conf](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/nginx.conf) — HTTP-кэш статики (`immutable` на `/assets/`) и `proxy_cache off` для `/api/` (SSE не должен кэшироваться и буферизоваться).
- [apps/support/src/pages/ServerPage.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/pages/ServerPage.tsx) — кэш TanStack Query с иерархическими ключами и инвалидацией после мутации retry.
- [apps/site/pages/index.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/site/pages/index.vue) — `useAsyncData('plans', ...)` на SSR; можно добавить `routeRules` со `swr` в Nuxt для кэширования отрендеренной страницы.
- Redis в проекте нет. Как бы добавил: сервис `redis` в compose, `@nestjs/cache-manager` для кэша, `@nestjs/throttler` с Redis-хранилищем для rate limit.

## Вопросы на собеседовании

::: details Какие уровни кэширования ты знаешь?
Браузер (HTTP-кэш), клиентская библиотека (TanStack Query), CDN, reverse proxy (nginx), in-memory в приложении, распределённый кэш (Redis), буферный пул БД. Чем ближе к пользователю, тем быстрее, но тем сложнее инвалидировать.
:::

::: details Что такое cache-aside?
Приложение читает из кэша, при промахе читает из БД и кладёт в кэш с TTL. При записи обновляет БД и удаляет ключ. Самая распространённая стратегия: кэшируется только нужное, отказ кэша не ломает систему.
:::

::: details Чем write-through отличается от write-behind?
Write-through пишет в кэш и синхронно в БД — кэш свежий, запись медленнее. Write-behind пишет в кэш, а в БД асинхронно пачками — быстро, но при падении кэша данные теряются. Write-behind подходит для счётчиков и метрик, не для денег.
:::

::: details Почему при записи ключ удаляют, а не обновляют?
При двух параллельных записях обновления кэша могут применяться в другом порядке, чем в БД, и в кэше останется старое значение. Удаление проще и безопаснее: следующий читатель загрузит актуальное. Порядок — сначала БД, потом удаление.
:::

::: details Как инвалидировать кэш?
TTL как базовая страховка всегда; явное удаление после записи; версионированные ключи; событийная инвалидация через pub/sub для локальных кэшей нескольких инстансов. Выбор зависит от того, сколько устаревания допустимо.
:::

::: details Реализуй LRU-кэш.
На `Map`: она хранит порядок вставки. В `get` удаляю и вставляю ключ заново — он становится самым свежим. В `set` после вставки, если размер больше ёмкости, удаляю первый ключ из `map.keys()`. Всё O(1). Классически — хеш-таблица плюс двусвязный список.
:::

::: details LRU или LFU?
LRU выкидывает давно не использованное — хорошо для большинства нагрузок с временной локальностью. LFU выкидывает редко используемое — лучше, когда есть стабильно популярные ключи и разовые сканирования не должны их вытеснять. Redis поддерживает оба.
:::

::: details Что такое cache stampede и как его предотвратить?
Популярный ключ истёк, и множество запросов одновременно идут в БД за одним и тем же. Лечится single-flight или блокировкой (пересчитывает один), ранним фоновым обновлением, stale-while-revalidate и случайным jitter в TTL.
:::

::: details Что такое ETag и 304?
ETag — идентификатор версии ресурса, обычно хеш. Клиент при повторном запросе шлёт `If-None-Match`; если версия не изменилась, сервер отвечает `304 Not Modified` без тела. Экономит трафик, но не сам запрос.
:::

::: details Чем no-cache отличается от no-store?
`no-cache` разрешает хранить, но требует перепроверки у сервера перед каждым использованием. `no-store` запрещает хранить вообще. Для чувствительных данных — `no-store`.
:::

::: details Почему INCR в Redis безопасен для счётчиков?
Redis выполняет команды в одном потоке, каждая команда атомарна, поэтому параллельные инкременты от разных инстансов не теряются. Для нескольких команд атомарно — Lua-скрипт или MULTI/EXEC.
:::

::: details Какие проблемы у распределённой блокировки на Redis?
Блокировка может истечь, пока владелец ещё работает (GC-пауза), а при failover асинхронная реплика может потерять ключ — будет два владельца. Нужны токен владельца при удалении, продление, fencing token. Для корректности лучше блокировки в БД или etcd; Redis-блокировка — для эффективности.
:::

::: details Redis pub/sub или Streams?
Pub/sub — доставка только подключённым сейчас, без хранения: пропустил — потерял. Streams — лог с хранением, consumer groups и ack, можно дочитать пропущенное. Для инвалидации кэшей хватает pub/sub, для задач — Streams или брокер.
:::

::: details Что бы ты закэшировал в своём проекте?
Публичный список тарифов `GET /plans`: одинаков для всех, меняется только деплоем. HTTP-заголовки для браузера и CDN плюс in-memory кэш с TTL в сервисе. Инвалидация естественная — деплой перезапускает процессы; при появлении админки — версия ключа в Redis и событие для сброса локальных кэшей.
:::

## Шпаргалка

- Уровни: браузер → клиентская библиотека → CDN → reverse proxy → in-memory → Redis → buffer pool БД.
- Cache-aside: get → miss → БД → set с TTL; запись: БД, потом DEL.
- Write-through — свежо, медленная запись; write-behind — быстро, риск потери.
- TTL всегда. Удалять, не обновлять. Версии ключей. Pub/sub для локальных кэшей.
- LRU на Map: delete+set при доступе, удалить `keys().next()` при переполнении.
- Stampede: single-flight/lock, раннее обновление, SWR, jitter. Penetration: кэшировать пустое.
- HTTP: `max-age`, `s-maxage`, `private`/`public`, `no-cache` (перепроверь) vs `no-store` (не храни), `immutable`, ETag → 304.
- Redis: string, hash, list, set, zset, stream; команды атомарны; Lua для нескольких; pub/sub без хранения.
- Redis-lock: `SET NX PX` + токен + удаление Lua; для эффективности, не для корректности.
- BullMQ на Redis → `noeviction`.

## Почитать

- [MDN: HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching)
- [MDN: Cache-Control](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control)
- [Redis documentation](https://redis.io/docs/latest/)
- [NestJS: Caching](https://docs.nestjs.com/techniques/caching)
- [web.dev: Love your cache](https://web.dev/articles/love-your-cache)
- [System Design Primer: Cache](https://github.com/donnemartin/system-design-primer#cache)
