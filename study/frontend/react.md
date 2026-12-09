# React

React — библиотека для построения UI из компонентов: ты описываешь, **как интерфейс выглядит при данном состоянии**, а React сам приводит DOM к этому виду. На собеседовании спросят про ре-рендеры, keys, правила хуков, `useEffect` и его зависимости, мемоизацию, Context, React 18/19 и как ты разделяешь серверное и клиентское состояние. В MiniCloud на React 18 написана консоль поддержки `apps/support`.

## JSX и во что он компилируется

JSX — синтаксический сахар над вызовами функций. Это не HTML и не шаблон, а JavaScript-выражение.

```tsx
const el = (
  <button className="button" disabled={pending} onClick={onRetry}>
    {pending ? 'Retrying…' : 'Retry provisioning'}
  </button>
);

// Новый JSX transform (React 17+) компилирует это примерно в:
import { jsx as _jsx } from 'react/jsx-runtime';
const el = _jsx('button', {
  className: 'button',
  disabled: pending,
  onClick: onRetry,
  children: pending ? 'Retrying…' : 'Retry provisioning',
});
// Старый transform: React.createElement('button', {...}, children) — поэтому раньше
// нужен был import React в каждом файле.
```

Результат — **React-элемент**: обычный объект `{ type, props, key, ref }`, лёгкое описание того, что нарисовать. Отсюда правила JSX:

- `className` вместо `class`, `htmlFor` вместо `for`, `camelCase`-атрибуты (`onClick`, `tabIndex`);
- выражения в фигурных скобках, но не инструкции: `if` и `for` нельзя, можно тернарник, `&&`, `.map()`;
- один корневой элемент или фрагмент (`<>...</>`);
- компоненты с большой буквы — иначе JSX посчитает их HTML-тегом.

::: warning Подводный камень
`{count && <Badge />}` при `count === 0` выведет на экран `0`, потому что `0` — валидный узел. Пиши `{count > 0 && ...}` или тернарник.
:::

## Компоненты и props

Компонент — функция, которая принимает объект props и возвращает элементы. Props **только для чтения**: компонент не должен их менять (однонаправленный поток данных, one-way data flow).

```tsx
import type { Server } from '@minicloud/api-client';

interface Props {
  server: Server;
  pending: boolean;
  onRetry: () => void;
}

export function RetryButton({ server, pending, onRetry }: Props) {
  if (server.status !== 'failed') return null;
  return (
    <button className="button button--primary" disabled={pending} onClick={onRetry}>
      {pending ? 'Retrying…' : 'Retry provisioning'}
    </button>
  );
}
```

Это реальный компонент из support: данные вниз через props, события вверх через колбэк `onRetry`. Сам компонент ничего не знает про API — его легко тестировать. `return null` — «ничего не рендерить». `children` — особый prop для вложенного контента, тип `ReactNode`.

## State и иммутабельность

State — данные, которые принадлежат компоненту и при изменении вызывают ре-рендер. React сравнивает старое и новое значение через `Object.is`, поэтому **менять state можно только заменой**, а не мутацией.

```tsx
const [servers, setServers] = useState<Server[]>([]);

// Плохо: та же ссылка — React решит, что ничего не изменилось
servers.push(newServer);
setServers(servers);

// Хорошо: новый массив/объект
setServers((prev) => [newServer, ...prev]);
setServers((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'running' } : s)));
setServers((prev) => prev.filter((s) => s.id !== id));
```

Почему иммутабельность: дешёвое сравнение по ссылке (для `React.memo`, зависимостей хуков), предсказуемость, time-travel в devtools. Для глубоко вложенных структур берут Immer (он встроен в Redux Toolkit).

## Рендер и ре-рендер

«Рендер» в React — это **вызов функции компонента**, а не обновление DOM. Две фазы:

1. **Render phase** — React вызывает компоненты, получает новое дерево элементов, сравнивает со старым. Должна быть чистой (без побочных эффектов), может быть прервана и повторена.
2. **Commit phase** — применяет минимальные изменения к DOM, затем запускает `useLayoutEffect`, потом `useEffect`.

Компонент перерисовывается, когда:

- изменился его **state** (`setState` с новым значением);
- **перерисовался родитель** — по умолчанию все дети тоже, даже если props не изменились;
- изменилось значение **Context**, который он читает;
- изменились данные внешнего стора, на который он подписан (`useSyncExternalStore`, TanStack Query, Zustand).

Изменение props само по себе не причина — props меняются только потому, что перерисовался родитель.

::: tip Как сказать на собесе
«Ре-рендер — это не перерисовка DOM, а повторный вызов функции компонента. React потом сравнивает результат и трогает DOM, только если что-то реально поменялось. Лишний ре-рендер обычно дешёвый; оптимизировать стоит, когда профайлер показывает проблему».
:::

## Reconciliation и Virtual DOM

**Virtual DOM** — дерево React-элементов в памяти. **Reconciliation (согласование)** — алгоритм сравнения нового дерева со старым. Полное сравнение деревьев — O(n³), поэтому React использует эвристики за O(n):

1. Элементы **разного типа** → старое поддерево уничтожается целиком (со всем state), строится новое. `div` → `section` или `ComponentA` → `ComponentB` сбрасывает всё внутри.
2. Элементы **одного типа** → React обновляет атрибуты и рекурсивно идёт в детей.
3. Списки детей сопоставляются по **key**.

С React 16 под капотом **Fiber** — переписанный движок, где работа разбита на единицы (fiber-узлы), которые можно приостановить, приоритизировать и возобновить. Это основа concurrent rendering в React 18.

::: warning Подводный камень
Объявить компонент внутри другого компонента — ошибка: на каждый рендер создаётся новая функция = новый тип, и React каждый раз размонтирует и монтирует его заново, теряя state и фокус в инпутах.
:::

## Keys: почему не index

`key` говорит React, какой элемент списка какому соответствует между рендерами.

```tsx
{
  data.items.map((server) => (
    <tr key={server.id}>
      <td>{server.name}</td>
    </tr>
  ));
}
```

С `key={index}` при вставке в начало, удалении или сортировке индексы сдвигаются: React думает, что элемент 0 — это тот же элемент, просто с другими props. Результат — state (значение инпута, открытый дропдаун, фокус) «переезжает» к чужой строке, плюс лишние обновления DOM. Index допустим, только если список статичный: не сортируется, не фильтруется, не меняется.

Ключ должен быть стабильным и уникальным среди соседей. В support для строк отчёта, где нет id, используется составной ключ `` `${row.planId}-${row.status}` ``.

Трюк: смена `key` у компонента принудительно пересоздаёт его со сбросом state — `<ServerForm key={serverId} />`.

## Хуки и их правила

Хуки (hooks) — функции `use*`, которые дают функциональным компонентам state, эффекты, контекст. Правила:

1. Вызывать **только на верхнем уровне** компонента или кастомного хука — не в условиях, циклах, после раннего `return`.
2. Вызывать **только из React-функций** (компонентов и кастомных хуков).

Почему: React хранит хуки компонента как **связный список** и сопоставляет их по порядку вызова. Если на втором рендере один `useState` пропущен из-за `if`, все следующие получат чужие значения. Линтер `eslint-plugin-react-hooks` (он подключён в корне MiniCloud) ловит это автоматически.

```tsx
// Неправильно
if (!user) return <Navigate to="/login" />;
const [error, setError] = useState(null); // хук после раннего return

// Правильно: сначала все хуки, потом ранние return — как в LoginPage
const { user, login } = useAuth();
const [error, setError] = useState<string | null>(null);
const { register, handleSubmit, formState } = useForm<LoginForm>({ ... });
if (user) return <Navigate to="/servers" replace />;
```

## useState

```tsx
const [page, setPage] = useState(1);
const [user, setUser] = useState<User | null>(null);
const [loading, setLoading] = useState(hasTokens()); // вычисляется на КАЖДОМ рендере
const [rows, setRows] = useState(() => parseHugeCsv(raw)); // ленивая инициализация: только один раз
```

**Функциональное обновление** — когда новое значение зависит от предыдущего:

```tsx
setCount(count + 1);
setCount(count + 1); // count всё ещё старый в этом замыкании: итог +1

setCount((c) => c + 1);
setCount((c) => c + 1); // итог +2
```

**Батчинг (batching)**: несколько `setState` подряд дают **один** ре-рендер. В React 18 это работает везде (automatic batching): в обработчиках, промисах, `setTimeout`, нативных событиях. До 18 — только в синтетических обработчиках React.

`setState` асинхронен в том смысле, что новое значение будет доступно на следующем рендере, а не сразу после вызова. `flushSync` форсирует синхронное применение — нужно крайне редко.

## useEffect

Эффект синхронизирует компонент с **внешней системой**: сеть, подписки, таймеры, DOM-API, сторонние виджеты. Запускается **после** commit (после отрисовки).

```tsx
useEffect(() => {
  const es = new EventSource(`/api/v1/servers/stream?access_token=${token}`);
  es.onmessage = (e) => onEvent(JSON.parse(e.data));
  return () => es.close(); // cleanup: перед следующим запуском и при размонтировании
}, [token]); // перезапустить при смене token
```

| Массив зависимостей | Когда запускается                                               |
| ------------------- | --------------------------------------------------------------- |
| не передан          | после **каждого** рендера                                       |
| `[]`                | один раз после монтирования (cleanup — при размонтировании)     |
| `[a, b]`            | после монтирования и когда `a` или `b` изменились (`Object.is`) |

Реальный пример — проверка сохранённого токена при старте в [auth.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/auth.tsx):

```tsx
useEffect(() => {
  if (!hasTokens()) return;
  api.auth
    .me()
    .then((me) => (me.role === 'support' ? setUser(me) : clearTokens()))
    .catch(() => clearTokens())
    .finally(() => setLoading(false));
}, []);
```

### Гонки и отмена в эффектах

```tsx
useEffect(() => {
  const controller = new AbortController();
  fetch(`/api/v1/servers/${id}`, { signal: controller.signal })
    .then((r) => r.json())
    .then(setServer)
    .catch((e) => {
      if (e.name !== 'AbortError') setError(e);
    });
  return () => controller.abort(); // id сменился — старый ответ не перезапишет новый
}, [id]);
```

Ручной fetch в эффекте требует отмены, обработки ошибок, кэша, дедупликации — поэтому в реальных проектах для этого берут TanStack Query. Подробнее — [Состояние и данные](/frontend/state-and-data).

### StrictMode и двойной вызов

В dev-режиме `StrictMode` (обёрнут корень support в `main.tsx`) **монтирует компонент, размонтирует и монтирует снова**, то есть эффект запускается, чистится и запускается ещё раз. Цель — найти эффекты без корректного cleanup. Ещё он дважды вызывает функции рендера и инициализаторы state, чтобы найти нечистые. В production этого нет.

Если от двойного вызова что-то ломается (два подключения, два запроса с побочным эффектом) — у эффекта нет нормального cleanup, чинить надо эффект, а не выключать StrictMode.

### «Тебе может не понадобиться эффект»

Самая частая ошибка — эффект там, где он не нужен:

```tsx
// Плохо: лишний state и лишний рендер
const [fullName, setFullName] = useState('');
useEffect(() => setFullName(`${first} ${last}`), [first, last]);

// Хорошо: вычисляй во время рендера
const fullName = `${first} ${last}`;

// Плохо: реакция на событие через эффект
useEffect(() => {
  if (submitted) api.servers.create(form);
}, [submitted]);

// Хорошо: логика события — в обработчике события
const onSubmit = () => api.servers.create(form);

// Сбросить state при смене props — не эффектом, а key
<ServerEditor key={serverId} serverId={serverId} />;
```

Правило: эффект нужен, когда надо синхронизироваться с чем-то **вне React**. Производные данные — вычислять в рендере (дорогие — `useMemo`), реакции на действия пользователя — в обработчиках.

`useLayoutEffect` — то же, но синхронно после изменения DOM и **до** отрисовки. Нужен для замеров (`getBoundingClientRect`) и позиционирования тултипов без мигания. Блокирует отрисовку — не злоупотребляй.

## useRef

`useRef` возвращает изменяемый объект `{ current }`, который живёт весь жизненный цикл компонента. Изменение `current` **не вызывает ре-рендер**.

```tsx
const inputRef = useRef<HTMLInputElement>(null);
useEffect(() => inputRef.current?.focus(), []);
return <input ref={inputRef} />;

// Хранить значение между рендерами без ре-рендера: id таймера, предыдущее значение
const timer = useRef<number | undefined>(undefined);
timer.current = window.setTimeout(save, 500);
```

Не читай и не пиши `ref.current` во время рендера (кроме ленивой инициализации) — это делает рендер нечистым.

## useMemo, useCallback, React.memo

- `useMemo(() => compute(a), [a])` — кэширует **результат** вычисления между рендерами.
- `useCallback(fn, [deps])` — кэширует **саму функцию** (то же, что `useMemo(() => fn, deps)`).
- `React.memo(Component)` — компонент пропускает ре-рендер, если props поверхностно равны.

Они работают **только вместе**: `React.memo` бесполезен, если родитель на каждый рендер передаёт новый объект или новую стрелочную функцию.

```tsx
const Row = memo(function Row({ server, onSelect }: RowProps) { ... });

function Table({ servers }: { servers: Server[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const onSelect = useCallback((id: string) => setSelected(id), []);
  const sorted = useMemo(() => [...servers].sort(byName), [servers]);
  return sorted.map((s) => <Row key={s.id} server={s} onSelect={onSelect} />);
}
```

Когда реально нужны:

1. Дорогое вычисление (сортировка/фильтрация тысяч строк) — `useMemo`.
2. Значение передаётся в `memo`-компонент или в зависимости другого хука — `useCallback`/`useMemo`, чтобы ссылка была стабильной.
3. **Значение Context-провайдера** — иначе каждый рендер провайдера ре-рендерит всех потребителей.

Пример третьего случая — [auth.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/auth.tsx) в support:

```tsx
const login = useCallback(async (email: string, password: string) => { ... }, []);
const logout = useCallback(() => {
  clearTokens();
  setUser(null);
  queryClient.clear();
}, [queryClient]);

const value = useMemo(() => ({ user, loading, login, logout }), [user, loading, login, logout]);
return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
```

Когда не нужны: простые вычисления, примитивы, компоненты, которые и так дёшево рендерятся. Мемоизация сама стоит памяти и сравнения зависимостей. React Compiler (React 19) делает это автоматически.

## useContext и проблема ре-рендеров

Context передаёт значение вглубь дерева без «пробрасывания props» (prop drilling).

```tsx
const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
```

Кастомный хук с проверкой на `null` — хороший паттерн: тип без `| null` и понятная ошибка, если забыли провайдер.

**Проблема**: когда `value` провайдера меняется (по `Object.is`), перерисовываются **все** потребители, даже если им нужна только одна часть значения. `React.memo` не спасает — подписка на контекст пробивает мемоизацию. Решения:

- мемоизировать `value` (`useMemo`);
- разделить контекст: `AuthStateContext` и `AuthActionsContext` (действия стабильны и не меняются);
- для часто меняющегося глобального состояния взять стор с селекторами (Zustand, Redux), где компонент подписывается только на свой срез.

Context хорош для редко меняющихся вещей: тема, локаль, текущий пользователь, DI-зависимости (`QueryClient`).

## useReducer

Альтернатива `useState` для сложного состояния с несколькими связанными полями и переходами.

```tsx
type State = { status: 'idle' | 'loading' | 'error' | 'success'; data: Server[]; error?: string };
type Action =
  { type: 'start' } | { type: 'success'; data: Server[] } | { type: 'failure'; error: string };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'start':
      return { ...state, status: 'loading', error: undefined };
    case 'success':
      return { status: 'success', data: action.data };
    case 'failure':
      return { ...state, status: 'error', error: action.error };
  }
}

const [state, dispatch] = useReducer(reducer, { status: 'idle', data: [] });
dispatch({ type: 'start' });
```

Плюсы: логика переходов в чистой функции (легко тестировать), невозможные комбинации полей исключены дискриминированным union, `dispatch` стабилен — его безопасно передавать вниз через Context.

## Кастомные хуки

Кастомный хук — функция `use*`, которая вызывает другие хуки. Переиспользуется **логика**, а не state: каждый вызов получает своё состояние.

```tsx
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

export function useServer(id: string) {
  return useQuery({ queryKey: ['server', id], queryFn: () => api.servers.get(id) });
}
```

`useAuth()` в support — тоже кастомный хук. Это аналог композиблов во Vue ([Vue](/frontend/vue)).

## Формы: контролируемые vs неконтролируемые

| Контролируемый (controlled)                      | Неконтролируемый (uncontrolled)                     |
| ------------------------------------------------ | --------------------------------------------------- |
| значение в React state: `value` + `onChange`     | значение в DOM, читается через `ref` или `FormData` |
| ре-рендер на каждое нажатие                      | без ре-рендеров при вводе                           |
| легко валидировать «на лету», форматировать ввод | меньше кода, быстрее на больших формах              |

```tsx
// Контролируемый
const [q, setQ] = useState('');
<input value={q} onChange={(e) => setQ(e.target.value)} />;

// Неконтролируемый
<input defaultValue="web-1" ref={nameRef} />;
```

**react-hook-form** работает на неконтролируемых инпутах (через `register`, который возвращает `name`, `ref`, `onChange`, `onBlur`), поэтому не перерисовывает форму на каждую букву. **zod** описывает схему один раз и даёт и валидацию, и TypeScript-тип. Реальный код support:

```ts
// apps/support/src/schemas.ts
export const loginSchema = z.object({
  email: z.string().email('Enter a valid e-mail'),
  password: z.string().min(8, 'At least 8 characters'),
});
export type LoginForm = z.infer<typeof loginSchema>;
```

```tsx
// apps/support/src/pages/LoginPage.tsx
const { register, handleSubmit, formState } = useForm<LoginForm>({
  resolver: zodResolver(loginSchema),
  defaultValues: { email: 'support@minicloud.local', password: '' },
});

const onSubmit = handleSubmit(async ({ email, password }) => {
  setError(null);
  try {
    await login(email, password);
    navigate('/servers');
  } catch (e) {
    setError(e instanceof ApiClientError || e instanceof Error ? e.message : 'Login failed');
  }
});

return (
  <form className="card form" onSubmit={onSubmit} noValidate>
    <input type="email" {...register('email')} />
    <small className="form__error">{formState.errors.email?.message}</small>
    <button className="button button--primary" disabled={formState.isSubmitting}>
      Log in
    </button>
  </form>
);
```

`noValidate` выключает нативные подсказки браузера, чтобы все ошибки шли из zod. В `ServersPage` форма поиска получает значения через `values: filters` — источником правды остаётся URL, форма лишь синхронизируется с ним.

## React 18

- **`createRoot`** вместо `ReactDOM.render` — включает concurrent-возможности. В support: `createRoot(document.getElementById('root')!).render(...)`.
- **Concurrent rendering** — рендер можно прервать ради более срочного обновления (ввод пользователя), а потом продолжить. Не «многопоточность», а кооперативная приоритизация в одном потоке.
- **Automatic batching** — батчинг `setState` везде, включая промисы и таймеры.
- **`useTransition`** — пометить обновление как несрочное:

```tsx
const [isPending, startTransition] = useTransition();
const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
  setQuery(e.target.value); // срочно: инпут отвечает сразу
  startTransition(() => setFilter(e.target.value)); // фильтрация тяжёлого списка — может подождать
};
```

- **`useDeferredValue(value)`** — то же самое, когда у тебя нет доступа к сеттеру: отстающая копия значения.
- **`Suspense`** — показать fallback, пока дети «не готовы» (ленивый код, данные через Suspense-совместимую библиотеку):

```tsx
const ReportPage = lazy(() => import('./pages/ReportPage'));
<Suspense fallback={<p>Loading…</p>}>
  <ReportPage />
</Suspense>;
```

- **`useId`** — стабильный id для связки `label`/`aria-describedby`, одинаковый на сервере и клиенте.
- **`useSyncExternalStore`** — корректная подписка на внешние сторы без «разрывов» (tearing) при concurrent-рендере.
- **Streaming SSR** с `renderToPipeableStream` и выборочной гидратацией.

## React 19 кратко

- **Actions**: асинхронные функции в переходах; React сам ведёт pending-состояние, ошибки и оптимистичные обновления. `form action={fn}` принимает функцию.
- **`useActionState`** — состояние результата action (ошибка, данные) + `isPending`. **`useFormStatus`** — статус родительской формы изнутри кнопки.
- **`useOptimistic`** — показать ожидаемый результат, пока action выполняется; откатывается автоматически.
- **`use(promise | context)`** — прочитать промис (с Suspense) или контекст; в отличие от хуков, можно вызывать в условиях.
- **`ref` как обычный prop** — `forwardRef` больше не нужен. Context можно рендерить как `<Context>` вместо `<Context.Provider>`.
- **React Compiler** — плагин сборки, который автоматически мемоизирует компоненты и значения; `useMemo`/`useCallback` в новом коде становятся почти не нужны.
- Метаданные документа (`title`, `meta`) прямо в компонентах.

```tsx
const [optimisticName, setOptimisticName] = useOptimistic(server.name);
async function rename(formData: FormData) {
  const name = String(formData.get('name'));
  setOptimisticName(name);
  await saveServerName(server.id, name); // в api MiniCloud переименования нет — пример условный
}
```

MiniCloud на React 18 — переход на 19 для этого кода почти бесплатный: нет `forwardRef` и устаревших API.

## Server Components кратко

**React Server Components (RSC)** — компоненты, которые выполняются **только на сервере** (или при сборке): могут напрямую читать БД и файлы, их код не попадает в клиентский бандл. Интерактивные части помечаются `'use client'`. Server Actions (`'use server'`) — функции, которые клиент вызывает как RPC. Работают внутри фреймворка (Next.js App Router, React Router v7 в framework-режиме).

Отличие от SSR: SSR рендерит в HTML и потом гидратирует **весь** код компонента на клиенте; RSC вообще не отправляет код серверных компонентов на клиент — только результат в специальном формате.

## Роутинг: React Router

Support использует React Router v6 с вложенными маршрутами и layout-маршрутом:

```tsx
// apps/support/src/App.tsx
<Routes>
  <Route path="/login" element={<LoginPage />} />
  <Route element={<Layout />}>
    <Route index element={<Navigate to="/servers" replace />} />
    <Route path="/servers" element={<ServersPage />} />
    <Route path="/servers/:id" element={<ServerPage />} />
    <Route path="/users" element={<UsersPage />} />
    <Route path="/report" element={<ReportPage />} />
  </Route>
  <Route path="*" element={<Navigate to="/" replace />} />
</Routes>
```

`Layout` рендерит шапку и `Outlet` (место для вложенной страницы) и заодно работает как guard: без пользователя возвращает `Navigate to="/login"`. Хуки: `useParams()` (`:id`), `useNavigate()`, `useSearchParams()` (фильтры в URL), `NavLink` (класс `active`). В v6.4+ есть data-роутер (`createBrowserRouter`) с `loader`/`action`, в v7 библиотека объединилась с Remix.

## Error boundaries

Ошибка в рендере размонтирует **всё дерево**. Error boundary ловит ошибки рендера, жизненного цикла и конструкторов в своём поддереве и показывает запасной UI. Пишется только классом (функционального API нет; есть пакет `react-error-boundary`).

```tsx
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    reportToSentry(error, info.componentStack);
  }
  render() {
    return this.state.error ? <p>Что-то сломалось</p> : this.props.children;
  }
}
```

Не ловит: ошибки в обработчиках событий, асинхронном коде (`setTimeout`, промисы), SSR и в самом boundary. Их обрабатывают `try/catch` или состояние ошибки (как `error` из `useQuery`).

## Порталы

`createPortal(children, domNode)` рендерит поддерево в другой DOM-узел, оставляя его в React-дереве: контекст доступен, события **всплывают по React-дереву**, а не по DOM.

```tsx
function Modal({ children }: { children: ReactNode }) {
  return createPortal(<div className="modal">{children}</div>, document.body);
}
```

Зачем: модалки, тултипы, дропдауны — чтобы уйти от `overflow: hidden` и stacking context родителя (см. [HTML и CSS](/frontend/html-css)).

## Управление состоянием

| Инструмент              | Для чего                                   | Плюсы                                          | Минусы                                      |
| ----------------------- | ------------------------------------------ | ---------------------------------------------- | ------------------------------------------- |
| `useState`/`useReducer` | локальное состояние компонента             | встроено                                       | не делится между ветками                    |
| **Context**             | редко меняющиеся глобальные значения, DI   | встроено                                       | все потребители ре-рендерятся при изменении |
| **Redux Toolkit**       | крупное клиентское состояние, много команд | devtools, строгий поток, middleware, RTK Query | больше церемоний                            |
| **Zustand**             | клиентское глобальное состояние            | минимальный API, селекторы, нет провайдера     | меньше структуры                            |
| **TanStack Query**      | **серверное** состояние                    | кэш, дедупликация, refetch, инвалидация, retry | не для клиентского UI-состояния             |
| URL (`useSearchParams`) | фильтры, пагинация, вкладки                | шаринг ссылкой, back/forward                   | только строки                               |

Главная мысль для собеса: **сервер-стейт — это кэш чужих данных**, у него свои проблемы (устаревание, повторные запросы, гонки), и его не надо класть в Redux вручную. Support хранит всё серверное в TanStack Query, сессию — в Context, фильтры — в URL, и Redux ему не нужен.

```ts
// Zustand
const useUiStore = create<{ sidebar: boolean; toggle: () => void }>((set) => ({
  sidebar: true,
  toggle: () => set((s) => ({ sidebar: !s.sidebar })),
}));
const sidebar = useUiStore((s) => s.sidebar); // подписка только на этот срез
```

Подробно про TanStack Query — [Состояние и данные](/frontend/state-and-data).

### Мутация с инвалидацией: ServerPage

```tsx
// apps/support/src/pages/ServerPage.tsx
const server = useQuery({
  queryKey: ['server', id],
  queryFn: () => api.servers.get(id),
  refetchInterval: (query) => {
    const status = query.state.data?.status;
    return status && SETTLED_STATUSES.includes(status) ? false : 3000;
  },
});

const retry = useMutation({
  mutationFn: () => api.support.retry(id),
  onSuccess: () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['server', id] }),
      queryClient.invalidateQueries({ queryKey: ['support', 'servers'] }),
    ]),
});

<RetryButton server={s} pending={retry.isPending} onRetry={() => retry.mutate()} />;
```

Ключи иерархические: инвалидация `['server', id]` задевает и `['server', id, 'events']`. После `retry` статус станет `pending`, `refetchInterval` снова включит опрос раз в 3 секунды и выключит, когда статус «устаканится» (`SETTLED_STATUSES` из общих контрактов).

## Тестирование: Testing Library

Принцип Testing Library: **тестируй так, как пользуется человек** — ищи элементы по роли и тексту, а не по классам и внутреннему state.

```tsx
// apps/support/src/components/RetryButton.test.tsx
it('is shown for a failed server and calls onRetry', () => {
  const onRetry = vi.fn();
  render(<RetryButton server={server} pending={false} onRetry={onRetry} />);
  fireEvent.click(screen.getByRole('button', { name: 'Retry provisioning' }));
  expect(onRetry).toHaveBeenCalledOnce();
});

it('is hidden for any other status', () => {
  render(
    <RetryButton server={{ ...server, status: 'running' }} pending={false} onRetry={() => {}} />,
  );
  expect(screen.queryByRole('button')).toBeNull();
});
```

| Запрос     | Если не найдено          | Когда                       |
| ---------- | ------------------------ | --------------------------- |
| `getBy*`   | бросает ошибку           | элемент должен быть         |
| `queryBy*` | возвращает `null`        | проверить отсутствие        |
| `findBy*`  | промис, ждёт до таймаута | элемент появится асинхронно |

Приоритет запросов: `ByRole` → `ByLabelText` → `ByText` → `ByTestId` (крайний случай). `userEvent` из `@testing-library/user-event` реалистичнее `fireEvent` (печатает по буквам, учитывает фокус). Компоненты с `useQuery` оборачивают в `QueryClientProvider` со свежим клиентом и `retry: false`. Сеть мокают через MSW. Подробнее — [Тестирование](/basics/testing).

## В MiniCloud

- [apps/support/src/main.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/main.tsx) — `createRoot`, `StrictMode`, провайдеры `QueryClientProvider` → `BrowserRouter` → `AuthProvider`. Глобальный `QueryCache.onError` разлогинивает на 401, `retry` не повторяет 4xx.
- [apps/support/src/auth.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/auth.tsx) — Context + `useMemo`/`useCallback` для стабильного `value`, эффект проверки токена при старте, `queryClient.clear()` при выходе, чтобы данные одной сессии не утекли в другую.
- [apps/support/src/pages/ServersPage.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/pages/ServersPage.tsx) — фильтры в URL через `useSearchParams` + zod `safeParse`, `queryKey` с фильтрами, `keepPreviousData` без мерцания таблицы.
- [apps/support/src/pages/ServerPage.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/pages/ServerPage.tsx) — `useMutation` retry, инвалидация по иерархическим ключам, условный polling вместо SSE.
- [apps/support/src/components/RetryButton.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/components/RetryButton.tsx) и его тест — презентационный компонент, Testing Library по ролям.
- [apps/support/src/schemas.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/schemas.ts) — zod-схемы, `z.infer` для типов форм, `z.enum(SERVER_STATUSES)` из общих контрактов.
- [apps/support/src/App.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/App.tsx) и [Layout.tsx](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/components/Layout.tsx) — вложенные маршруты, layout-guard.

Чего нет и что бы добавил: error boundary вокруг `Outlet` (сейчас ошибка рендера уронит всю консоль), `React.lazy` для `ReportPage`, тесты страниц с `QueryClientProvider` и MSW, `useDebouncedValue` для поиска «на лету» вместо кнопки Search.

## Вопросы на собеседовании

::: details Что такое Virtual DOM и reconciliation?
Virtual DOM — дерево React-элементов (обычных объектов) в памяти. При обновлении React строит новое дерево и сравнивает со старым (reconciliation) эвристикой за O(n): разный тип — пересоздать поддерево, одинаковый — обновить props и идти в детей, списки сопоставлять по key. Затем в commit-фазе применяет к реальному DOM только разницу. Смысл не в «VDOM быстрее DOM», а в декларативности при приемлемой производительности.
:::

::: details Когда компонент ре-рендерится?
Когда меняется его state, когда ре-рендерится родитель (по умолчанию все дети тоже), когда меняется значение контекста, который он читает, или внешний стор, на который он подписан. Изменение props — следствие ре-рендера родителя. Чтобы ребёнок пропускал рендер при тех же props, нужен `React.memo` и стабильные ссылки в props.
:::

::: details Почему не стоит использовать index как key?
При вставке, удалении или сортировке индексы сдвигаются, и React сопоставляет элементы неправильно: state, значения неконтролируемых инпутов и фокус переезжают к чужим строкам, плюс лишние обновления DOM. Нужен стабильный уникальный id из данных. Index допустим только для статичного списка.
:::

::: details Почему хуки нельзя вызывать в условиях?
React хранит состояние хуков компонента в списке и сопоставляет их по порядку вызова. Если из-за условия один хук пропущен, все последующие получат чужие данные. Поэтому хуки — только на верхнем уровне, до ранних return, и это проверяет линтер `react-hooks/rules-of-hooks`.
:::

::: details Зачем функциональное обновление в setState?
Значение state в замыкании фиксировано на момент рендера. Если вызвать `setCount(count + 1)` дважды, оба вызова видят одно и то же старое `count`. `setCount(c => c + 1)` получает актуальное значение из очереди обновлений. Также нужно в эффектах и колбэках, чтобы не тащить state в зависимости.
:::

::: details Что такое automatic batching в React 18?
Несколько обновлений state подряд объединяются в один ре-рендер. До 18 это работало только внутри обработчиков событий React, а в промисах и `setTimeout` каждый `setState` давал отдельный рендер. С `createRoot` батчинг работает везде. Отказаться можно через `flushSync`.
:::

::: details Как работают зависимости useEffect и cleanup?
Эффект запускается после commit, затем при изменении любой зависимости (сравнение через `Object.is`). Без массива — после каждого рендера, с пустым — один раз. Функция cleanup выполняется перед следующим запуском эффекта и при размонтировании: там закрывают подписки, таймеры, отменяют запросы через `AbortController`.
:::

::: details Почему эффект в dev вызывается дважды?
Это `StrictMode`: в dev он монтирует, размонтирует и снова монтирует компонент, чтобы проверить, что у эффектов правильный cleanup и они устойчивы к повторному запуску. В production такого нет. Если что-то ломается — значит, эффект не убирает за собой, и это надо чинить.
:::

::: details Когда не нужен useEffect?
Для вычисления данных из props/state — считай прямо в рендере. Для реакции на действие пользователя — пиши в обработчике события. Для сброса state при смене prop — используй `key`. Для загрузки данных — лучше библиотека вроде TanStack Query. Эффект нужен только для синхронизации с внешней системой.
:::

::: details Когда нужны useMemo и useCallback?
Для дорогих вычислений, для стабильных ссылок, которые передаются в `React.memo`-компоненты или в зависимости других хуков, и для `value` контекст-провайдера. Без `React.memo` у ребёнка `useCallback` бесполезен. Мемоизация не бесплатна, и React Compiler в 19 делает её автоматически.
:::

::: details В чём проблема Context с производительностью?
Все потребители ре-рендерятся при любом изменении `value`, даже если используют только его часть, и `React.memo` это не останавливает. Решения: мемоизировать `value`, разделить контекст на state и actions или на несколько мелких, для частых обновлений взять стор с селекторами (Zustand, Redux).
:::

::: details Контролируемые vs неконтролируемые компоненты?
Контролируемый — значение в React state, меняется через `onChange`, React — источник правды; удобно для мгновенной валидации и форматирования, но ре-рендер на каждый символ. Неконтролируемый — значение живёт в DOM, читается через ref или при сабмите. react-hook-form использует неконтролируемые инпуты, поэтому быстрый даже на больших формах.
:::

::: details Что дают useTransition и useDeferredValue?
Позволяют пометить обновление как несрочное: React сначала применит срочное (ввод в инпут), а тяжёлый рендер (фильтрация большого списка) выполнит с низким приоритетом и сможет прервать, если пришёл новый ввод. `useTransition` — когда есть доступ к сеттеру, даёт `isPending`. `useDeferredValue` — когда есть только значение.
:::

::: details Что нового в React 19?
Actions и хуки вокруг них (`useActionState`, `useFormStatus`, `useOptimistic`), `use()` для промисов и контекста, `ref` как обычный prop без `forwardRef`, метаданные документа в компонентах, стабильные Server Components и Server Actions. Плюс React Compiler, который автоматически мемоизирует.
:::

::: details Server Components vs SSR?
SSR рендерит компоненты в HTML на сервере, но потом весь их код отправляется на клиент для гидратации. Server Components выполняются только на сервере, их код на клиент не идёт, они могут напрямую ходить в БД. Интерактивные части помечаются `'use client'`. Обычно используются вместе внутри фреймворка вроде Next.js.
:::

::: details Что ловят error boundaries, а что нет?
Ловят ошибки при рендере, в методах жизненного цикла и конструкторах дочерних компонентов. Не ловят ошибки в обработчиках событий, асинхронном коде, при SSR и в самом boundary. Пишутся классом с `getDerivedStateFromError` и `componentDidCatch` или через `react-error-boundary`.
:::

::: details Где хранить серверные данные в React-приложении?
В специализированном кэше: TanStack Query, SWR или RTK Query. Серверное состояние — это копия чужих данных, ему нужны кэш, дедупликация, фоновое обновление, инвалидация после мутаций, retry, отмена. Хранить его в Redux вручную — переписывать всё это. Клиентское состояние (UI, сессия) — отдельно: Context, Zustand, Redux.
:::

::: details Как тестировать React-компоненты?
Testing Library: рендерить компонент, искать элементы по роли и тексту, взаимодействовать через `userEvent`, проверять видимый результат, а не внутренний state. Для асинхронного — `findBy*` и `waitFor`. Сеть мокать через MSW, для TanStack Query — свежий `QueryClient` с `retry: false` в каждом тесте.
:::

## Шпаргалка

- JSX → `jsx()`/`createElement()` → объект-элемент `{ type, props, key }`.
- Рендер = вызов функции; commit = изменения DOM; эффекты после commit.
- Ре-рендер: свой state, рендер родителя, контекст, внешний стор.
- Разный тип элемента → пересоздание поддерева; key — идентичность в списке, не index.
- Хуки — только на верхнем уровне; порядок вызова = идентичность.
- `setState(prev => ...)` для зависимых обновлений; React 18 батчит везде.
- `useEffect` — синхронизация с внешним миром, cleanup обязателен; StrictMode в dev монтирует дважды.
- `useRef` — изменяемое значение без ре-рендера и доступ к DOM.
- `memo` + `useCallback`/`useMemo` работают только вместе; мемоизируй `value` контекста.
- react-hook-form — неконтролируемые инпуты; zod — схема + тип через `z.infer`.
- React 18: `createRoot`, concurrent, `useTransition`, `Suspense`, `useId`.
- React 19: Actions, `use`, `useOptimistic`, `ref` как prop, Compiler.
- Сервер-стейт — TanStack Query; клиентский — Context/Zustand/Redux; фильтры — URL.
- Testing Library: `getBy`/`queryBy`/`findBy`, приоритет `ByRole`.

## Почитать

- [react.dev: Learn React](https://react.dev/learn)
- [react.dev: You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)
- [react.dev: Rules of Hooks](https://react.dev/reference/rules/rules-of-hooks)
- [TanStack Query](https://tanstack.com/query/latest)
- [Testing Library](https://testing-library.com/docs/react-testing-library/intro/)
- [patterns.dev](https://www.patterns.dev/)
