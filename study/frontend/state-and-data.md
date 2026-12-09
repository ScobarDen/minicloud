# Состояние и данные на клиенте

Большая часть багов фронтенда — не в вёрстке, а в данных: устаревший список после мутации, гонка ответов, двойной заказ по повторному клику, токен истёк посреди запроса. На собеседовании fullstack-разработчика спросят, где ты держишь какое состояние, почему серверные данные отдельно, как работает TanStack Query, как отменять запросы, как обновлять токен и как сделать живые обновления. В MiniCloud одна и та же задача решена тремя способами в трёх фронтах — это отличный материал для ответа.

## Виды состояния

| Вид                          | Что это                                | Где хранить                                    | Пример в MiniCloud                                     |
| ---------------------------- | -------------------------------------- | ---------------------------------------------- | ------------------------------------------------------ |
| **Локальное** (local/UI)     | нужно одному компоненту                | `useState`, `ref`                              | `busy`, `error` в `OrderView`                          |
| **Глобальное клиентское**    | нужно многим, принадлежит клиенту      | Pinia, Redux, Zustand, Context                 | токены и пользователь в `useAuthStore`, `AuthProvider` |
| **Серверное** (server state) | копия данных, которые живут на сервере | TanStack Query, SWR, RTK Query, `useAsyncData` | списки серверов, пользователей, отчёт                  |
| **URL-состояние**            | фильтры, страница, вкладка             | query string, параметры маршрута               | `?q=&status=&page=` в support                          |
| **Состояние формы**          | вводимые значения, ошибки, touched     | react-hook-form, `v-model` + `ref`             | формы входа и поиска                                   |

Правило выбора: начинай с самого локального места и поднимай выше, только когда данные нужны кому-то ещё. Если данные пришли с сервера — это серверное состояние, даже если лежит в Pinia. Если состояние должно пережить перезагрузку и делиться ссылкой — его место в URL.

## Почему серверное состояние — отдельная история

Серверные данные **не принадлежат** клиенту: клиент видит снимок, который в любой момент может устареть. Отсюда задачи, которых нет у клиентского состояния:

- **кэширование** — не грузить одно и то же при каждом монтировании;
- **дедупликация** — три компонента просят одни данные → один запрос;
- **устаревание и фоновое обновление** — когда считать данные несвежими и перезапрашивать (при фокусе окна, реконнекте, по интервалу);
- **инвалидация после мутаций** — после `retry` список и карточка должны обновиться;
- **retry** с backoff при сетевых ошибках;
- **пагинация**, бесконечная прокрутка, отмена, гонки;
- **сборка мусора** — выкинуть из памяти данные, которые никто не смотрит.

Написать это всё в Redux/Pinia руками — значит написать свою плохую версию TanStack Query. Поэтому современный подход: **серверное состояние — в специализированном кэше, клиентское — в сторе**, и стор становится маленьким.

## TanStack Query

TanStack Query (бывший React Query) — асинхронный менеджер состояния: кэш с ключами, где каждая запись знает, как себя загрузить. Есть версии для React, Vue, Solid, Svelte.

### queryKey и queryFn

```tsx
// apps/support/src/pages/ServersPage.tsx
const { data, isLoading, error } = useQuery({
  queryKey: ['support', 'servers', { ...filters, page }],
  queryFn: () =>
    api.support.servers({ q: filters.q, status: filters.status || undefined, page, limit: LIMIT }),
  placeholderData: keepPreviousData,
});
```

- **Ключ — это адрес в кэше.** Массив, хешируется детерминированно (порядок полей в объекте не важен). Всё, от чего зависит `queryFn`, должно быть в ключе — иначе при смене фильтра ты получишь данные старого фильтра.
- Ключи **иерархические**: `['server', id]` — префикс `['server', id, 'events']`. Инвалидация по префиксу задевает обе.
- Удобно держать фабрику ключей:

```ts
export const serverKeys = {
  all: ['server'] as const,
  detail: (id: string) => ['server', id] as const,
  events: (id: string) => ['server', id, 'events'] as const,
};
```

### staleTime vs gcTime

```mermaid
stateDiagram-v2
  [*] --> fresh: успешная загрузка
  fresh --> stale: прошло staleTime (по умолчанию 0)
  stale --> fresh: refetch (монтирование, фокус окна, reconnect, invalidate)
  stale --> inactive: ушёл последний подписчик
  fresh --> inactive: ушёл последний подписчик
  inactive --> [*]: прошло gcTime (по умолчанию 5 минут)
  inactive --> stale: снова появился подписчик (показать кэш + refetch)
```

|              | `staleTime`                                          | `gcTime` (в v4 — `cacheTime`)                           |
| ------------ | ---------------------------------------------------- | ------------------------------------------------------- |
| Что меряет   | сколько данные считаются **свежими**                 | сколько **неиспользуемые** данные лежат в памяти        |
| По умолчанию | `0` — сразу устаревают                               | 5 минут                                                 |
| Влияет на    | будет ли **фоновый refetch** при монтировании/фокусе | будет ли **мгновенный показ из кэша** при возврате      |
| Пример       | справочник тарифов: `staleTime: Infinity`            | вернулся на страницу через минуту — таблица видна сразу |

Типичная путаница на собесе: `gcTime` не про свежесть. Stale-данные всё равно показываются (stale-while-revalidate), просто в фоне уходит новый запрос.

Флаги: `isPending` — данных ещё нет; `isLoading` = `isPending && isFetching` (первая загрузка); `isFetching` — идёт любой запрос, включая фоновый; `isPlaceholderData` — показываются данные предыдущего ключа.

### Мутации и invalidateQueries

```tsx
// apps/support/src/pages/ServerPage.tsx
const retry = useMutation({
  mutationFn: () => api.support.retry(id),
  onSuccess: () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['server', id] }),
      queryClient.invalidateQueries({ queryKey: ['support', 'servers'] }),
    ]),
});
```

`invalidateQueries` помечает подходящие запросы как stale и **сразу перезапрашивает активные** (те, что сейчас на экране); неактивные обновятся при следующем монтировании. Возврат промиса из `onSuccess` держит мутацию в `isPending`, пока данные не обновятся, — кнопка не разблокируется раньше времени.

Альтернатива — записать ответ мутации прямо в кэш, если сервер вернул актуальный объект:

```ts
onSuccess: (server) => queryClient.setQueryData(['server', server.id], server),
```

### Optimistic updates

Оптимистичное обновление — показать результат **до** ответа сервера и откатить при ошибке.

```ts
useMutation({
  mutationFn: (id: string) => api.servers.stop(id),
  onMutate: async (id) => {
    await queryClient.cancelQueries({ queryKey: ['server', id] }); // чтобы фоновый refetch не перезатёр
    const previous = queryClient.getQueryData<Server>(['server', id]);
    queryClient.setQueryData<Server>(['server', id], (s) => s && { ...s, status: 'stopping' });
    return { previous };
  },
  onError: (_err, id, context) => {
    queryClient.setQueryData(['server', id], context?.previous); // откат
  },
  onSettled: (_data, _err, id) => queryClient.invalidateQueries({ queryKey: ['server', id] }),
});
```

В v5 есть упрощённый вариант без работы с кэшем: рендерить `mutation.variables`, пока `mutation.isPending`. В React 19 — `useOptimistic`.

### retry и глобальная обработка ошибок

```tsx
// apps/support/src/main.tsx
const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      if (error instanceof ApiClientError && error.status === 401) {
        clearTokens();
        window.location.assign('/login');
      }
    },
  }),
  defaultOptions: {
    queries: {
      retry: (count, error) =>
        !(error instanceof ApiClientError && error.status < 500) && count < 1,
    },
  },
});
```

По умолчанию TanStack Query повторяет упавший запрос 3 раза с экспоненциальной задержкой. Повторять 4xx бессмысленно: 404 или 403 при повторе не изменятся. Support повторяет только 5xx и сетевые ошибки, и только один раз. Глобальный `onError` на `QueryCache` — одно место для реакции на 401, который остался после автоматического refresh внутри api-client.

### Ещё полезное

- `placeholderData: keepPreviousData` — при смене страницы показывать старую, пока грузится новая (таблица не мерцает).
- `refetchInterval` — polling; может быть функцией от данных (support опрашивает сервер каждые 3 секунды, пока статус не «устоялся»).
- `enabled: false` — зависимые запросы (не грузить, пока нет `id`).
- `select` — трансформировать/выбрать часть данных, компонент ре-рендерится только при изменении результата `select`.
- `prefetchQuery` — подгрузить при наведении на ссылку.
- `useInfiniteQuery` — бесконечная лента; `useSuspenseQuery` — режим Suspense.
- `queryClient.clear()` при логауте — support делает это в `auth.tsx`, чтобы данные одной сессии не показались следующему пользователю.

## Клиентское состояние: Pinia и Redux

Когда серверное состояние вынесено в кэш, в сторе остаётся немного: сессия, настройки, UI-флаги, черновики.

```ts
// Redux Toolkit
const uiSlice = createSlice({
  name: 'ui',
  initialState: { sidebar: true, theme: 'light' as 'light' | 'dark' },
  reducers: {
    toggleSidebar: (state) => {
      state.sidebar = !state.sidebar; // Immer внутри: «мутация» превращается в иммутабельное обновление
    },
  },
});
```

Панель MiniCloud держит в Pinia **и** серверные данные (список серверов) — это сознательный выбор: список обновляется не перезапросами, а потоком SSE-событий, и стор, который умеет `applyStatusEvent`, — естественное место. Но кэша, дедупликации и инвалидации там нет: каждая загрузка — явный вызов `load()`. Для Vue есть `@tanstack/vue-query` и Pinia Colada, если это станет проблемой.

## Типизированный API-клиент: packages/api-client

Все три фронта ходят в API через один пакет. URL, заголовки, обновление токена и формат ошибки написаны **один раз**, типы берутся из `packages/contracts`, общих с бэкендом.

```ts
// packages/api-client/src/client.ts (сокращено)
export function createApiClient(options: ApiClientOptions = {}) {
  async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    let response = await send(method, path, opts, options.getAccessToken?.() ?? null);

    if (response.status === 401 && options.refreshAccessToken) {
      const fresh = await options.refreshAccessToken();
      if (fresh) response = await send(method, path, opts, fresh);
    }

    if (response.status === 204) return undefined as T;
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new ApiClientError((payload as ApiError | null) ?? { statusCode: response.status, ... });
    }
    return payload as T;
  }

  return {
    servers: {
      list: (query: PageQuery = {}) => request<Page<Server>>('GET', '/servers', { query: { ...query } }),
      create: (body: CreateServerRequest, idempotencyKey: string = newIdempotencyKey()) =>
        request<Server>('POST', '/servers', { body, headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey } }),
      streamUrl: (accessToken: string) => `${baseUrl}${API_PREFIX}/servers/stream?access_token=...`,
      // ...
    },
  };
}
```

### Повтор запроса после refresh токена

Access token живёт 15 минут. Клиент не заставляет каждый экран обрабатывать истечение: получив 401, он **один раз** вызывает `refreshAccessToken` и повторяет тот же запрос с новым токеном.

```mermaid
sequenceDiagram
  participant UI
  participant C as api-client
  participant A as api
  UI->>C: servers.list()
  C->>A: GET /servers (Bearer старый)
  A-->>C: 401
  C->>C: refreshAccessToken() — общий промис
  C->>A: POST /auth/refresh (через anonymousApi)
  A-->>C: новые токены
  C->>A: GET /servers (Bearer новый)
  A-->>C: 200
  C-->>UI: Page of Server
```

Две важные детали, которые есть и в panel, и в support:

1. **Single-flight refresh.** Пять запросов одновременно получили 401 — refresh должен быть один, иначе refresh token с ротацией будет израсходован пять раз и четыре вызова упадут. Решение — общий промис:

```ts
// apps/panel/src/stores/auth.ts
let refreshing: Promise<string | null> | null = null;

refresh(): Promise<string | null> {
  refreshing ??= this.renewTokens().finally(() => {
    refreshing = null;
  });
  return refreshing;
},
```

2. **Отдельный клиент без refresh для самого refresh.** Если бы `/auth/refresh` вернул 401 через обычный клиент, тот снова попытался бы сделать refresh и ждал бы сам себя. Поэтому `anonymousApi` (panel) и `bareClient` (support) создаются без `refreshAccessToken`.

### Единый формат ошибок: ApiClientError

```ts
export class ApiClientError extends Error {
  constructor(readonly body: ApiError) {
    super(body.message);
    this.name = 'ApiClientError';
  }
  get status(): number {
    return this.body.statusCode;
  }
}
```

API всегда отвечает конвертом `{ statusCode, error, message, details?, path, timestamp }` (его формирует глобальный exception filter в NestJS). Клиент превращает любой не-2xx в `ApiClientError` с этим конвертом, а UI решает, что показать: `details` по полям для 400, `message` для остального, редирект для 401. В панели это одна функция:

```ts
// apps/panel/src/errors.ts
export function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.body.details?.length ? error.body.details.join('; ') : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
```

`instanceof` + геттер `status` позволяет писать точные условия: `e.status < 500`, `e.status === 409`.

### Idempotency-Key

Заказ сервера — неидемпотентный `POST`. Если ответ потерялся по таймауту, пользователь нажмёт «Order» снова — и получит два сервера и два счёта. Решение — **ключ идемпотентности**: клиент генерирует UUID на попытку заказа, API запоминает результат по ключу и на повтор с тем же ключом возвращает уже созданный сервер.

```ts
// apps/panel/src/views/OrderView.vue
let idempotencyKey = newIdempotencyKey(); // один на попытку заказа, а не на клик

async function submit(): Promise<void> {
  try {
    const server = await servers.order({ name: name.value, planId: planId.value }, idempotencyKey);
    await router.push({ name: 'server', params: { id: server.id } });
  } catch (e) {
    // 4xx — api точно ничего не создал, следующая отправка — новый заказ.
    // Сеть или 5xx — неизвестно, создал ли; ключ сохраняем, повтор безопасен.
    if (e instanceof ApiClientError && e.status < 500) idempotencyKey = newIdempotencyKey();
    error.value = errorMessage(e);
  }
}
```

Это хороший пример того, что надёжность — сквозная задача фронта и бэка. Серверная сторона — в [Проектирование API](/backend/api-design) и [Надёжность доставки](/messaging/reliability).

## Состояния загрузки: loading / error / empty / success

У каждого экрана с данными минимум четыре состояния — и каждое надо нарисовать.

```vue
<!-- apps/panel/src/views/ServersView.vue -->
<template>
  <p v-if="error" class="alert alert--error">{{ error }}</p>
  <p v-if="servers.loading && !servers.items.length">{{ t('common.loading') }}</p>
  <p v-else-if="!servers.items.length" class="servers__empty">{{ t('servers.empty') }}</p>
  <table v-else class="card table">
    ...
  </table>
</template>
```

Обрати внимание на `loading && !items.length`: спиннер только при **первой** загрузке. При перелистывании старая таблица остаётся на экране — это то же, что `keepPreviousData` в TanStack Query. Мигание «спиннер → таблица» на каждый клик раздражает сильнее, чем короткая задержка.

Ещё приёмы: скелетоны вместо спиннеров (меньше CLS), задержка показа спиннера на 200–300 мс (быстрые ответы не мигают), дискриминированный union вместо трёх булевых флагов:

```ts
type Remote<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; error: ApiClientError }
  | { status: 'success'; data: T };
```

## Отмена запросов: AbortController

```ts
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 10_000);

try {
  const res = await fetch('/api/v1/servers', { signal: controller.signal });
} catch (e) {
  if (e instanceof DOMException && e.name === 'AbortError') return; // отменили сами — не ошибка
  throw e;
} finally {
  clearTimeout(timeout);
}

// Короче: таймаут из коробки
await fetch(url, { signal: AbortSignal.timeout(10_000) });
// Комбинировать сигналы
await fetch(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) });
```

Отмена нужна: при размонтировании компонента, при смене параметров (новый поиск отменяет старый), по таймауту. TanStack Query передаёт `signal` в `queryFn` и сам отменяет при смене ключа:

```ts
useQuery({ queryKey: ['users', q], queryFn: ({ signal }) => fetchUsers(q, { signal }) });
```

Важно: отмена на клиенте **не отменяет работу на сервере** — запрос уже мог дойти и выполниться. Для мутаций отмена не гарантия, что ничего не произошло (снова к идемпотентности).

## Гонки ответов (race conditions)

Пользователь печатает «we», потом «web». Запрос «we» пришёл **позже**, чем «web», и перезаписал правильный результат.

```ts
// Решение 1: отменять предыдущий
let controller: AbortController | null = null;
async function search(q: string) {
  controller?.abort();
  controller = new AbortController();
  results.value = await api.search(q, { signal: controller.signal });
}

// Решение 2: игнорировать устаревший ответ (если отменять нельзя)
let lastRequest = 0;
async function search(q: string) {
  const current = ++lastRequest;
  const data = await api.search(q);
  if (current === lastRequest) results.value = data;
}
```

Решение 3 — ключ кэша: в TanStack Query ответ записывается под **свой** ключ (`['users', 'we']`), а компонент читает ключ текущего запроса, так что гонка невозможна по построению. В Vue `watch` даёт `onCleanup` для того же паттерна.

## Debounce поиска

**Debounce** — выполнить действие, когда пользователь перестал печатать N мс. **Throttle** — не чаще раза в N мс (скролл, resize).

```ts
function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: A) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}
```

```tsx
// React: дебаунсим значение, а запрос — через ключ TanStack Query
const [input, setInput] = useState('');
const q = useDebouncedValue(input, 300);
const { data } = useQuery({
  queryKey: ['support', 'users', { q }],
  queryFn: () => api.support.users({ q }),
  enabled: q.length === 0 || q.length >= 2,
  placeholderData: keepPreviousData,
});
```

Debounce уменьшает количество запросов, но **не решает гонки** — нужны оба механизма. В support поиск сделан по кнопке Search с записью фильтров в URL: проще, ссылку можно вставить в тикет, а живой поиск был бы следующим улучшением.

## Живые данные: SSE в панели

Путь одного события в MiniCloud:

```mermaid
flowchart LR
  W[worker] -- "server.status" --> X["minicloud.events (fanout)"]
  X --> Q["очередь инстанса api"]
  Q --> R["RabbitService.statusEvents$"]
  R --> S["GET /servers/stream (SSE)"]
  S --> E["EventSource в panel"]
  E --> P["Pinia applyStatusEvent"]
  P --> V["все views перерисованы"]
```

```ts
// apps/panel/src/stores/servers.ts
connectStream(): void {
  const auth = useAuthStore();
  if (stream || !auth.accessToken) return;
  stream = new EventSource(api.servers.streamUrl(auth.accessToken));
  stream.onmessage = (message: MessageEvent<string>) => {
    this.applyStatusEvent(JSON.parse(message.data) as ServerStatusEvent);
  };
  stream.onerror = () => {
    if (stream?.readyState !== EventSource.CLOSED) return;
    this.disconnectStream();
    void auth.refresh().then((token) => {
      if (token) this.connectStream();
    });
  };
},
```

**Переподключение.** `EventSource` сам переподключается при обрыве сети (`readyState === CONNECTING`), с задержкой, которую сервер может задать полем `retry:`. Но если сервер ответил ошибкой (например, 401 из-за истёкшего токена), браузер закрывает поток насовсем (`CLOSED`). Поэтому `onerror` различает два случая: при `CONNECTING` ничего не делаем, при `CLOSED` — refresh токена и новый поток с новым URL.

**Токен в query — почему.** Браузерный `EventSource` не умеет ставить заголовки — нет способа передать `Authorization: Bearer`. Варианты:

| Способ                                                                      | Плюсы                                          | Минусы                                                                                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `?access_token=` (MiniCloud)                                                | просто, работает с текущей JWT-схемой          | токен может попасть в access-логи и историю; разрешён только на одном маршруте (`@AllowQueryToken()`), access живёт 15 минут |
| cookie-сессия                                                               | браузер шлёт cookie сам                        | нужна cookie-аутентификация и CSRF-защита                                                                                    |
| одноразовый тикет                                                           | короткоживущий, бесполезен после использования | ещё один эндпоинт                                                                                                            |
| `fetch` + `ReadableStream` (или библиотека `@microsoft/fetch-event-source`) | можно заголовки                                | реконнект пишешь сам                                                                                                         |

**Время жизни потока** управляется в `App.vue`: `watch` на `auth.isAuthenticated` с `immediate: true` открывает поток при входе и закрывает при выходе — любой показанный view получает обновления через стор.

**Начальное состояние + поток.** SSE приносит только события после подключения. Поэтому страница сначала грузит текущее состояние через REST (`load()`), а потом накладывает события. Окно между загрузкой и подключением может пропустить событие — в MiniCloud это закрывается тем, что `ServerView` на каждое событие своего сервера перезагружает данные целиком, а не применяет дельту. В продакшене добавили бы `Last-Event-ID` и replay с сервера.

Support вместо SSE использует **polling** через `refetchInterval` — на консоль смотрит один сотрудник, и простота важнее. Это компромисс, описанный в ADR-0007.

## Оптимистичные обновления vs ожидание сервера

| Оптимистично                                                                                       | Ждать подтверждения                                             |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| мгновенный отклик UI                                                                               | честное отображение реального состояния                         |
| нужен откат при ошибке                                                                             | проще код, нет отката                                           |
| подходит, когда успех почти гарантирован и действие локально: лайк, переименование, перетаскивание | подходит, когда результат определяет сервер или внешний процесс |

**В MiniCloud — ожидание событий**, и это осознанно. Нажатие «Stop» не останавливает сервер: API проверяет переход по машине состояний (может ответить 409), ставит команду в очередь, worker асинхронно выполняет её и публикует события `stopping` → `stopped`. Если бы UI оптимистично показал `stopped`, он бы **соврал** — сервер ещё работает, и переход может провалиться. Поэтому:

1. API сразу возвращает сервер в промежуточном статусе (`stopping`), панель делает `upsert` этим ответом;
2. дальше статус двигает только поток событий;
3. кнопки берут доступность из общей машины состояний — `canTransition(server.status, 'stopping')`, — так UI никогда не предлагает команду, которую API отклонит.

Пульсирующий бейдж переходных статусов честно показывает: «работаем». Это хороший ответ на вопрос «когда оптимистичные обновления — плохая идея»: при асинхронных процессах с внешним исполнителем.

## Монорепо и общие контракты (ADR-0006)

```mermaid
flowchart TB
  C["packages/contracts: типы, машина состояний, константы"]
  AC["packages/api-client: HTTP, токены, ошибки, Idempotency-Key"]
  T["packages/ui-tokens: CSS-переменные"]
  API["apps/api (NestJS)"]
  W["apps/worker"]
  P["apps/panel (Vue)"]
  S["apps/site (Nuxt)"]
  SU["apps/support (React)"]
  C --> API
  C --> W
  C --> AC
  AC --> P
  AC --> S
  AC --> SU
  T --> P
  T --> S
  T --> SU
```

- **contracts** — единственный источник правды о форме данных (`Server`, `Page<T>`, `ApiError`) и о машине состояний (`SERVER_TRANSITIONS`, `canTransition`, `SETTLED_STATUSES`). API проверяет переходы, worker — перед каждым шагом, panel — чтобы решить, какие кнопки показывать. Поменял переход в одном месте — поменялись все трое.
- **api-client** — ломающее изменение API ломает **сборку** клиентов (`typecheck`), а не продакшен.
- **ui-tokens** — общий внешний вид через CSS-переменные, потому что компоненты между Vue и React не поделить.
- pnpm workspaces (`workspace:*`), общие пакеты собираются tsup раньше приложений.

Альтернативы для собеса: генерация клиента из OpenAPI (`openapi-typescript`, Orval) — когда бэкенд не на TS; tRPC — когда клиент и сервер на TS и не нужен публичный REST; GraphQL Codegen.

## Три фронта рядом: загрузка списка

|                      | panel — Vue + Pinia                                                          | site — Nuxt `useAsyncData`                                  | support — React + TanStack Query                                           |
| -------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| Где загружается      | в браузере, после `onMounted`, action `load()`                               | на сервере при SSR, payload переиспользуется при гидратации | в браузере, при монтировании компонента с `useQuery`                       |
| Где живут данные     | state стора (`items`, `page`, `total`)                                       | `data` ref по ключу `'plans'` в payload                     | кэш `QueryClient` по ключу `['support', 'servers', filters]`               |
| Кэш между страницами | стор живёт всё время — данные остаются, но обновляются только явным `load()` | на клиенте ключ переиспользуется в пределах навигации       | есть: `staleTime`/`gcTime`, мгновенный показ + фоновый refetch             |
| Дедупликация         | нет                                                                          | по ключу                                                    | по ключу                                                                   |
| Обновление           | SSE патчит state (`applyStatusEvent`)                                        | `refresh()` вручную                                         | инвалидация после мутаций, `refetchInterval`                               |
| Пагинация            | `page` в сторе, кнопки вызывают `load(page)`                                 | — (тарифы без пагинации)                                    | `page` в URL + в ключе, `keepPreviousData`                                 |
| Фильтры              | —                                                                            | —                                                           | в URL (`useSearchParams`), валидируются zod                                |
| Состояние загрузки   | `loading` в сторе, спиннер только при первой загрузке                        | `await` блокирует рендер до данных (SSR), `error` ref       | `isLoading`, `error`, `isPlaceholderData`                                  |
| Ошибки               | `try/catch` в view → `errorMessage()`                                        | `error` из `useAsyncData` → мягкое сообщение                | `error` из `useQuery`, глобальный `onError` на 401, `retry` только для 5xx |
| SEO                  | нет (за логином)                                                             | да                                                          | нет (за логином)                                                           |
| Когда выбирать       | живые данные из потока, небольшое приложение                                 | публичные страницы, SEO, быстрый первый экран               | много таблиц, фильтров, мутаций — серверные данные главное                 |

::: tip Как сказать на собесе
«В MiniCloud я специально сделал один сценарий тремя способами. Панель — Pinia-стор, потому что список живёт от SSE-событий, и стор их применяет. Витрина — Nuxt с `useAsyncData`, потому что тарифы нужны поисковикам в HTML. Консоль поддержки — TanStack Query, потому что там таблицы с фильтрами в URL и мутации, и кэш с инвалидацией избавляет от ручного кода. Общее у всех — типизированный api-client и контракты».
:::

## В MiniCloud

- [packages/api-client/src/client.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/client.ts) — `request()` с повтором после refresh, `ApiClientError`, `Idempotency-Key` в `servers.create`, `streamUrl` для SSE. Тесты [client.test.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/client.test.ts) фиксируют все три поведения через подменённый `fetch`.
- [packages/api-client/src/errors.ts](https://github.com/ScobarDen/minicloud/blob/main/packages/api-client/src/errors.ts) — класс ошибки с конвертом API и геттером `status`.
- [apps/panel/src/stores/auth.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/auth.ts) и [apps/support/src/api.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/api.ts) — single-flight refresh через общий промис и отдельный клиент без refresh.
- [apps/panel/src/stores/servers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/servers.ts) — список в Pinia, SSE с переподключением, `applyStatusEvent`.
- [apps/panel/src/views/OrderView.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/views/OrderView.vue) — ключ идемпотентности на попытку и правило его смены по статусу ошибки.
- [apps/support/src/main.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/main.tsx), [ServersPage.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/pages/ServersPage.tsx), [ServerPage.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/pages/ServerPage.tsx) — `QueryClient` с `retry` и глобальным 401, ключи с фильтрами, `keepPreviousData`, мутация с инвалидацией, условный polling.
- [apps/site/pages/index.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/site/pages/index.vue) — `useAsyncData` на SSR.
- [docs/adr/0006-three-clients-shared-contracts.md](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0006-three-clients-shared-contracts.md) и [docs/adr/0007-live-statuses-via-sse.md](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0007-live-statuses-via-sse.md) — почему три клиента с общими пакетами и почему SSE с токеном в URL.

Чего нет и что бы улучшил: `AbortController` в api-client (сейчас `request` не принимает `signal`, и TanStack Query не может отменять запросы — добавил бы `signal` в `RequestOptions`), таймауты запросов, `Last-Event-ID` для догоняющей доставки SSE, синхронизация логаута между вкладками (`storage`-событие или `BroadcastChannel`), живой поиск с debounce в support.

## Вопросы на собеседовании

::: details Какие виды состояния бывают на фронтенде и где их хранить?
Локальное UI-состояние — в компоненте. Глобальное клиентское (сессия, тема, настройки) — в сторе или контексте. Серверное — в специализированном кэше вроде TanStack Query. URL-состояние (фильтры, страница) — в query string, чтобы работали ссылки и кнопка «назад». Форма — в библиотеке форм. Начинать с самого локального и поднимать только при необходимости.
:::

::: details Почему серверное состояние не стоит хранить в Redux/Pinia?
Это копия чужих данных, которая устаревает. Ей нужны кэш, дедупликация, фоновое обновление, инвалидация после мутаций, retry, отмена, сборка мусора — в сторе всё это пишется вручную. Библиотеки серверного состояния делают это декларативно по ключам. Исключение — когда данные обновляются потоком событий и логика их применения нетривиальна, как в панели MiniCloud.
:::

::: details Чем staleTime отличается от gcTime?
`staleTime` — сколько данные считаются свежими; пока свежие, при монтировании и фокусе окна фоновый запрос не уходит. По умолчанию 0. `gcTime` — сколько неиспользуемые данные хранятся в памяти после ухода последнего подписчика, по умолчанию 5 минут; пока лежат, их можно мгновенно показать при возврате. Stale-данные показываются, просто параллельно идёт refetch.
:::

::: details Как обновить данные после мутации?
Три способа: инвалидировать связанные запросы (`invalidateQueries`) — они перезапросятся; записать ответ сервера в кэш через `setQueryData`; оптимистично обновить кэш до ответа и откатить при ошибке. Инвалидация — самый надёжный и простой вариант, его использует support после `retry`.
:::

::: details Как сделать optimistic update и откат?
В `onMutate` отменить текущие запросы этого ключа, сохранить предыдущее значение, записать ожидаемое через `setQueryData` и вернуть снимок как context. В `onError` восстановить снимок. В `onSettled` инвалидировать ключ, чтобы синхронизироваться с сервером. В v5 можно проще — рендерить `variables` мутации, пока она в `isPending`.
:::

::: details Когда оптимистичные обновления — плохая идея?
Когда результат определяет сервер или асинхронный процесс и он может отличаться от ожидаемого: оплата, создание инфраструктуры, переходы по машине состояний. В MiniCloud кнопка «Stop» не показывает `stopped` сразу — сервер ещё работает, worker может упасть, API может ответить 409. Поэтому UI показывает промежуточный статус от API и ждёт событий.
:::

::: details Как организовать обновление access-токена на клиенте?
Перехватывать 401 в одном месте — в HTTP-клиенте или interceptor'е. Вызывать refresh один раз для всех одновременных запросов (общий промис), повторять исходный запрос с новым токеном. Сам refresh делать клиентом без этой логики, чтобы не зациклиться. Если refresh не удался — логаут и редирект на вход.
:::

::: details Что такое Idempotency-Key и зачем он на фронте?
Уникальный ключ, который клиент отправляет с неидемпотентным запросом (создание заказа). Сервер запоминает результат по ключу и на повтор возвращает тот же результат вместо создания дубля. Ключ генерируется на попытку операции, а не на клик: повтор после таймаута идёт с тем же ключом. Новый ключ — только когда точно известно, что прошлая попытка ничего не создала (4xx).
:::

::: details Как отменить запрос и зачем?
`AbortController` + `signal` в `fetch`; `controller.abort()` отклоняет промис с `AbortError`. Нужно при размонтировании, смене параметров поиска и таймауте, чтобы не тратить ресурсы и не записывать устаревший ответ. При этом сервер может уже выполнить запрос — отмена на клиенте не откат.
:::

::: details Что такое гонка ответов и как её избежать?
Запросы ушли в одном порядке, а ответы пришли в другом, и старый ответ перезаписал новый. Решения: отменять предыдущий запрос через `AbortController`, игнорировать ответы с устаревшим номером запроса, или хранить ответы по ключу параметров (как TanStack Query), чтобы показывать ответ именно для текущего ключа.
:::

::: details Debounce vs throttle?
Debounce выполняет функцию, когда события прекратились на N мс — для поиска по вводу. Throttle выполняет не чаще раза в N мс — для скролла, resize, mousemove. Debounce не защищает от гонок, его комбинируют с отменой или ключами кэша.
:::

::: details Как сделать живые обновления статусов на фронте?
Варианты: polling (просто, но задержка и лишние запросы), SSE (односторонний поток по HTTP с авто-реконнектом), WebSocket (двусторонний). Для статусов достаточно SSE. Схема: сначала загрузить текущее состояние через REST, потом накладывать события. Обрабатывать переподключение и истечение токена. В MiniCloud панель использует SSE, а консоль поддержки — polling через `refetchInterval`.
:::

::: details Почему токен для EventSource передаётся в URL и чем это плохо?
Браузерный `EventSource` не поддерживает пользовательские заголовки, `Authorization` не поставить. Токен в query может попасть в логи прокси и историю. Смягчения: принимать query-токен только на этом маршруте, короткое время жизни токена. Альтернативы — cookie-сессия, одноразовый тикет, `fetch` со стримом вместо `EventSource`.
:::

::: details Зачем общий пакет контрактов между фронтом и бэком?
Типы запросов, ответов и ошибок описаны один раз. Если бэкенд меняет форму данных, фронты перестают компилироваться — ошибка ловится в CI, а не у пользователя. Ещё туда можно положить общую бизнес-логику: в MiniCloud — машину состояний сервера, по которой API валидирует команды, а UI решает, какие кнопки активны.
:::

::: details Как бы ты показывал состояния загрузки?
Различать первую загрузку и фоновое обновление: спиннер или скелетон только когда данных ещё нет, при обновлении оставлять старые данные. Отдельно рисовать ошибку с возможностью повтора и пустое состояние с подсказкой. Не мигать спиннером на быстрых ответах. Моделировать состояние дискриминированным union, а не набором булевых флагов.
:::

::: details Где хранить фильтры и пагинацию?
В URL: тогда работают «назад/вперёд», перезагрузка и шаринг ссылкой. В support MiniCloud фильтры в `useSearchParams`, валидируются zod при чтении, а ключ запроса строится из них. Форма лишь синхронизируется с URL.
:::

## Шпаргалка

- Состояние: локальное → глобальное клиентское → серверное → URL → форма.
- Серверное состояние — кэш чужих данных: ключ, свежесть, инвалидация, retry, дедупликация.
- `queryKey` содержит всё, от чего зависит запрос; ключи иерархические.
- `staleTime` (0) — когда делать фоновый refetch; `gcTime` (5 мин) — когда выкинуть неиспользуемое.
- Мутация → `invalidateQueries` / `setQueryData` / optimistic с откатом.
- `retry` не для 4xx; глобальный `onError` для 401; `queryClient.clear()` при логауте.
- api-client: 401 → один refresh (общий промис) → повтор; отдельный клиент для refresh.
- `ApiClientError` = конверт API + `status`.
- Idempotency-Key — на попытку, не на клик; новый только после 4xx.
- `AbortController` — отмена; гонки — отмена, номер запроса или ключ кэша.
- Debounce — ввод; throttle — скролл.
- SSE: REST-снимок + события; `CONNECTING` — сам переподключится, `CLOSED` — refresh и заново; токен в query.
- MiniCloud ждёт событий, а не оптимистичен: статусы определяет worker.
- Три фронта: Pinia + SSE / Nuxt SSR / TanStack Query.

## Почитать

- [TanStack Query: Overview](https://tanstack.com/query/latest/docs/framework/react/overview)
- [TanStack Query: Important Defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults)
- [MDN: AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController)
- [MDN: Server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events)
- [Pinia](https://pinia.vuejs.org/)
- [nuxt.com: Data Fetching](https://nuxt.com/docs/getting-started/data-fetching)
