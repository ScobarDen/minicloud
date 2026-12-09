# Nuxt 3

Nuxt — метафреймворк над Vue: серверный рендеринг, файловый роутинг, автоимпорты, свой сервер Nitro и конвенции вместо ручной настройки. На собеседовании спросят: как работает SSR и гидратация, откуда берётся hydration mismatch, чем `useFetch` отличается от `useAsyncData` и `$fetch`, почему запрос выполняется дважды, как устроены `runtimeConfig` и server routes. В MiniCloud на Nuxt 3 сделана публичная витрина `apps/site`.

## Зачем Nuxt

| Проблема чистого Vue SPA                                  | Что даёт Nuxt                                                        |
| --------------------------------------------------------- | -------------------------------------------------------------------- |
| пустой HTML — поисковики и превью ссылок не видят контент | **SSR/SSG**: HTML с данными приходит с сервера                       |
| медленный первый экран (LCP ждёт JS + запросы)            | контент виден до загрузки JS                                         |
| роутер настраивается вручную                              | **файловый роутинг**: `pages/servers/[id].vue` → `/servers/:id`      |
| импорты в каждом файле                                    | **автоимпорты** `ref`, `computed`, композиблов, компонентов, утилит  |
| для API и прокси нужен отдельный бэкенд                   | **Nitro**: server routes в `server/api`                              |
| конфигурация Vite, SSR-сборки, мета-тегов                 | всё из коробки: `useHead`, `useSeoMeta`, code splitting по страницам |

Когда **не** нужен: приложение целиком за логином и SEO не важно — обычной Vue SPA + Vite хватит (так сделана панель MiniCloud).

## Рендеринг: SSR → HTML → гидратация

```mermaid
sequenceDiagram
  participant B as Браузер
  participant N as "Nitro (Nuxt-сервер)"
  participant A as "apps/api"
  B->>N: GET /
  N->>N: создать Vue-приложение, выполнить setup страниц
  N->>A: useAsyncData('plans') → GET /api/v1/plans
  A-->>N: JSON тарифов
  N->>N: renderToString → HTML
  N-->>B: HTML + payload window.__NUXT__ (сериализованные данные)
  B->>B: загрузка JS, создание приложения
  B->>B: useAsyncData('plans') берёт данные из payload, без запроса
  B->>B: гидратация: навешивание обработчиков на готовый DOM
```

Ключевое: код `setup` выполняется **дважды** — на сервере и в браузере. Поэтому данные с сервера сериализуются в **payload** страницы, и клиентский `useAsyncData` по тому же ключу берёт их оттуда, а не запрашивает повторно. После первой загрузки приложение работает как SPA: переходы по `NuxtLink` рендерятся на клиенте, и `useAsyncData` уже делает запрос из браузера.

### Hydration mismatch

**Hydration mismatch** — HTML, который пришёл с сервера, не совпадает с тем, что отрендерил клиент при гидратации. Vue выдаёт предупреждение и пытается исправить DOM — это мигание и лишняя работа, а иногда сломанная разметка.

Причины:

| Причина               | Пример                                                                          | Как чинить                                                                                |
| --------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Время и случайность   | `new Date().toLocaleString()`, `Math.random()`, `crypto.randomUUID()` в шаблоне | вычислить на сервере и передать через `useState`/payload, или рендерить только на клиенте |
| Браузерные API        | `window.innerWidth`, `localStorage`, `navigator.language` в рендере             | `onMounted`, `ClientOnly`, `import.meta.client`                                           |
| Часовой пояс и локаль | сервер в UTC, браузер в Europe/Moscow                                           | фиксированная таймзона/локаль при форматировании                                          |
| Невалидный HTML       | `div` внутри `p`, `tr` без `tbody` — браузер переставляет узлы                  | валидная вложенность                                                                      |
| Разные данные         | `$fetch` в `setup` вернул на клиенте другое, чем на сервере                     | `useFetch`/`useAsyncData`                                                                 |
| Состояние вне запроса | глобальная переменная модуля на сервере, общая для всех пользователей           | `useState`, Pinia                                                                         |

```vue
<template>
  <ClientOnly>
    <LocalTime :iso="server.createdAt" />
    <template #fallback>—</template>
  </ClientOnly>
</template>
```

::: danger Утечка состояния между пользователями
На сервере модуль загружается **один раз на процесс**. `const cache = ref([])` на верхнем уровне файла — это общее состояние всех запросов всех пользователей. Данные одного клиента окажутся у другого. Состояние на запрос — только через `useState`, Pinia или `event.context`.
:::

## Режимы рендеринга

```ts
export default defineNuxtConfig({
  ssr: true, // по умолчанию; false — чистая SPA
  routeRules: {
    '/': { prerender: true }, // SSG: HTML при сборке
    '/pricing': { swr: 3600 }, // кэш на сервере, обновление в фоне раз в час
    '/blog/**': { isr: 600 }, // ISR на платформах с поддержкой (Vercel, Netlify)
    '/dashboard/**': { ssr: false }, // эти маршруты — только клиентский рендер
    '/api/**': { cors: true, headers: { 'cache-control': 'no-store' } },
    '/old': { redirect: '/new' },
  },
});
```

| Режим         | Как включить                          | Когда                                         |
| ------------- | ------------------------------------- | --------------------------------------------- |
| Universal SSR | по умолчанию                          | динамические публичные страницы               |
| SPA           | `ssr: false`                          | всё за логином, хостинг как статики           |
| SSG           | `nuxi generate` или `prerender: true` | лендинги, документация                        |
| SWR / ISR     | `swr: N` / `isr: N` в `routeRules`    | контент меняется, но не на каждый запрос      |
| Гибридный     | `routeRules` на разные пути           | маркетинг — SSG, кабинет — SPA, каталог — SWR |

Гибридный рендеринг — главная фишка Nuxt 3: один проект, разные стратегии для разных URL. В MiniCloud витрина целиком на SSR. Тарифы меняются редко, поэтому `'/': { swr: 60 }` было бы разумной оптимизацией.

## Структура проекта

```
apps/site/
├─ app.vue              корневой компонент (без layouts — сразу NuxtPage)
├─ nuxt.config.ts
├─ pages/               файловый роутинг
│  ├─ index.vue         → /
│  └─ register.vue      → /register
├─ components/          автоимпорт: PlanCard.vue → PlanCard
├─ composables/         автоимпорт: useApi.ts → useApi()
├─ utils/               автоимпорт хелперов: format.ts
└─ server/
   └─ api/v1/[...path].ts   Nitro-маршрут /api/v1/**
```

| Папка                                                 | Назначение                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `pages/`                                              | маршруты; `[id].vue` — параметр, `[...slug].vue` — catch-all, `index.vue` — корень папки          |
| `layouts/`                                            | обёртки страниц (`default.vue`, `definePageMeta({ layout: 'admin' })`), рендерятся в `NuxtLayout` |
| `components/`                                         | автоимпорт; `components/base/Button.vue` → `BaseButton`; суффикс `.client.vue`/`.server.vue`      |
| `composables/`                                        | автоимпорт композиблов (только верхний уровень папки)                                             |
| `utils/`                                              | автоимпорт хелперов                                                                               |
| `server/api/`, `server/routes/`, `server/middleware/` | серверный код Nitro                                                                               |
| `middleware/`                                         | middleware маршрутов (клиент + сервер)                                                            |
| `plugins/`                                            | код при старте приложения (`defineNuxtPlugin`), суффиксы `.client`/`.server`                      |
| `public/`                                             | статика как есть (`favicon.ico`)                                                                  |
| `assets/`                                             | обрабатывается сборщиком (SCSS, картинки)                                                         |
| `error.vue`                                           | страница ошибки                                                                                   |

```ts
// plugins/api.ts — пример плагина: общий экземпляр клиента через provide
export default defineNuxtPlugin(() => {
  const api = createApiClient({ baseUrl: '' });
  return { provide: { api } }; // доступен как useNuxtApp().$api
});
```

::: tip Автоимпорты явно
В `apps/site/pages/index.vue` импорты всё равно написаны явно из `#imports` — проще читать новичку, и общий ESLint видит имена. Автоимпорты работают и так, это вопрос стиля команды.
:::

## Загрузка данных: useFetch vs useAsyncData vs $fetch

|                                                   | `$fetch`                                                  | `useAsyncData(key, fn)`                                 | `useFetch(url, opts)`                             |
| ------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------- |
| Что это                                           | обёртка над `fetch` (ofetch): JSON, ошибки, базовый URL   | композибл: выполняет любую async-функцию SSR-безопасно  | `useAsyncData` + `$fetch` в одном                 |
| Передаёт данные с сервера на клиент через payload | **нет**                                                   | да                                                      | да                                                |
| Ключ                                              | —                                                         | задаёшь явно                                            | генерируется из URL и опций                       |
| Реактивность                                      | нет                                                       | `data`, `pending`/`status`, `error`, `refresh`, `clear` | то же + реактивный URL/query перезапускают запрос |
| Где                                               | обработчики событий, server routes, внутри `useAsyncData` | любой источник: SDK, свой клиент, несколько запросов    | простой запрос по URL                             |

```ts
// В setup — данные для рендера
const { data: plans, error, status, refresh } = await useAsyncData('plans', () => api.plans.list());

const page = ref(1);
const { data } = await useFetch('/api/v1/plans', { query: { page } }); // смена page → новый запрос

// В обработчике — $fetch (или свой клиент)
async function submit() {
  await $fetch('/api/v1/auth/register', { method: 'POST', body: form });
}
```

### Двойной запрос при $fetch в setup

```ts
// Плохо
const plans = await $fetch('/api/v1/plans');
```

На сервере запрос выполнится при SSR, но результат **не попадёт в payload**. В браузере `setup` выполнится снова — и запрос уйдёт второй раз. Двойная нагрузка на API, а если ответ отличается — hydration mismatch. Правило: в `setup` для данных рендера — `useFetch`/`useAsyncData`, `$fetch` — в обработчиках событий и внутри `useAsyncData`.

### Ключи

Ключ связывает серверный результат с клиентским вызовом через payload и дедуплицирует одинаковые вызовы. У `useAsyncData` он явный (`'plans'`), у `useFetch` генерируется автоматически из URL и опций — но если в одном месте URL строится динамически, лучше задать `key` явно. Два разных запроса под одним ключом перезапишут данные друг друга. `refreshNuxtData('plans')` и `clearNuxtData('plans')` работают по ключу.

### Опции lazy, server, immediate

```ts
// lazy: не блокировать навигацию — страница отрисуется сразу, data заполнится позже
const { data, status } = useLazyAsyncData('servers', () => api.servers.list());
// то же: useAsyncData(..., { lazy: true })

// server: false — выполнять только в браузере (например, данные зависят от localStorage-токена)
const { data: me } = await useAsyncData('me', () => api.auth.me(), { server: false });

// immediate: false — не запускать, пока не вызовешь execute()
const { execute } = useFetch('/api/v1/report', { immediate: false });

// pick / transform — урезать payload
const { data } = await useFetch('/api/v1/plans', {
  transform: (plans) => plans.map(({ id, name, priceMonthly }) => ({ id, name, priceMonthly })),
});

// watch — перезапуск при изменении источников
useAsyncData('servers', () => api.servers.list({ page: page.value }), { watch: [page] });
```

При `server: false` во время SSR `data` пуст, поэтому шаблон должен обрабатывать состояние загрузки. `lazy` без `await` — ты обязан показать `status === 'pending'`.

::: warning Подводный камень
`useAsyncData`/`useFetch` — композиблы: вызываются только синхронно в `setup`, плагине или middleware, не внутри `onClick` и не после произвольного `await` в произвольной функции. В обработчиках — `$fetch` или `refresh()`.
:::

## useState в Nuxt vs Pinia

`useState(key, init)` — SSR-безопасный ref, общий для всех компонентов по ключу. Значение создаётся на сервере **для этого запроса**, сериализуется в payload и восстанавливается на клиенте.

```ts
// composables/useCurrency.ts
export const useCurrency = () => useState<'USD' | 'RUB'>('currency', () => 'USD');

// в любом компоненте
const currency = useCurrency();
currency.value = 'RUB';
```

| `useState`                                        | Pinia (`@pinia/nuxt`)                  |
| ------------------------------------------------- | -------------------------------------- |
| один ref по ключу, без структуры                  | сторы с state/getters/actions          |
| встроен, ноль зависимостей                        | модуль, devtools, плагины, тесты стора |
| для пары глобальных значений: тема, валюта, флаги | для доменной логики с действиями       |

Обе вещи решают главную проблему SSR — **изоляцию состояния между запросами**. Обычный `ref` на уровне модуля на сервере был бы общим для всех пользователей. Значения должны быть сериализуемы в JSON (не классы, не функции).

## Nitro и server routes

**Nitro** — серверный движок Nuxt: собирает сервер в самодостаточный `.output/server/index.mjs`, работает на Node, Bun, Deno, edge (Cloudflare Workers, Vercel), умеет кэш, хранилище, задачи. Построен на **h3** (минималистичный HTTP-фреймворк).

```ts
// server/api/health.get.ts → GET /api/health
export default defineEventHandler(() => ({ ok: true }));

// server/api/servers/[id].get.ts → GET /api/servers/:id
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id');
  const query = getQuery(event);
  const body = await readBody(event); // для POST
  if (!id) throw createError({ statusCode: 400, statusMessage: 'id is required' });
  return { id, query };
});
```

Суффикс метода в имени файла (`.get.ts`, `.post.ts`) ограничивает метод. Хелперы h3: `getQuery`, `readBody`, `readValidatedBody` (с zod), `getHeader`, `setCookie`, `getCookie`, `proxyRequest`, `sendRedirect`.

### Прокси в MiniCloud

```ts
// apps/site/server/api/v1/[...path].ts
export default defineEventHandler((event) => {
  const { apiInternalUrl } = useRuntimeConfig(event);
  const path = getRouterParam(event, 'path') ?? '';
  const query = getRequestURL(event).search;
  return proxyRequest(event, `${apiInternalUrl}/api/v1/${path}${query}`);
});
```

Catch-all `[...path]` ловит всё под `/api/v1/` и пересылает в `apps/api` по внутренней сети Docker (`http://api:3000`). Зачем:

- браузер ходит на **тот же origin**, что и сайт, — CORS не нужен;
- внутренний адрес API не светится в клиентском бандле;
- витрина не становится вторым бэкендом: никакой бизнес-логики, чистый прокси.

```ts
// apps/site/composables/useApi.ts
export function useApi() {
  const config = useRuntimeConfig();
  return createApiClient({ baseUrl: import.meta.server ? config.apiInternalUrl : '' });
}
```

Один и тот же `useApi()` на сервере ходит в api напрямую (без лишнего хопа), а в браузере — по относительному URL через Nitro-прокси. `import.meta.server` / `import.meta.client` — флаги окружения, которые сборщик заменяет константами и вырезает мёртвый код.

## runtimeConfig и env

```ts
// apps/site/nuxt.config.ts
runtimeConfig: {
  apiInternalUrl: 'http://localhost:3000', // только сервер
  public: {
    panelUrl: 'http://localhost:8081', // сервер + браузер
  },
},
```

```yaml
# docker-compose.yml
environment:
  NUXT_API_INTERNAL_URL: http://api:3000
  NUXT_PUBLIC_PANEL_URL: http://localhost:8081
```

- Всё вне `public` — **приватное**: доступно только на сервере, не попадает в payload. Сюда секреты, внутренние URL, ключи API.
- `public` — сериализуется в HTML и виден всем.
- Переопределяется в **рантайме** переменными `NUXT_` + ключ в SCREAMING_SNAKE_CASE (`apiInternalUrl` → `NUXT_API_INTERNAL_URL`, `public.panelUrl` → `NUXT_PUBLIC_PANEL_URL`). Поэтому **один Docker-образ** работает в любом окружении — без пересборки.
- Читается через `useRuntimeConfig()` (в server routes — `useRuntimeConfig(event)`).

::: warning Подводный камень
`process.env.X` в коде страниц вычисляется при сборке или недоступен в браузере. Переменная, заданная только при `nuxt build`, «запечётся» в образ. Правильно — ключ в `runtimeConfig` с дефолтом и переопределение через `NUXT_*` при запуске. `appConfig` (`app.config.ts`) — для публичной конфигурации, известной при сборке (тема, названия).
:::

## SEO: useSeoMeta и useHead

```ts
// apps/site/pages/index.vue
useSeoMeta({
  title: 'Cloud servers in seconds',
  description:
    'Simple virtual servers with honest monthly prices. Pick a plan and start in seconds.',
  ogTitle: 'MiniCloud: cloud servers in seconds',
  ogDescription: 'Simple virtual servers with honest monthly prices.',
  ogType: 'website',
});

// Для всего остального — useHead
useHead({
  htmlAttrs: { lang: 'ru' },
  link: [{ rel: 'canonical', href: 'https://minicloud.example/' }],
  script: [{ type: 'application/ld+json', innerHTML: JSON.stringify(schemaOrg) }],
});
```

`useSeoMeta` — типизированный плоский API для мета-тегов (защищает от опечаток вроде `og:titel`). Глобальные значения — в `app.head` конфига: в MiniCloud там `lang`, `viewport` и `titleTemplate: '%s · MiniCloud'`, поэтому заголовок страницы становится «Cloud servers in seconds · MiniCloud». Теги рендерятся на сервере — поисковики и превью в мессенджерах видят их без JS.

## Middleware маршрутов

```ts
// middleware/auth.ts — именованный
export default defineNuxtRouteMiddleware((to) => {
  const token = useCookie('token');
  if (!token.value) return navigateTo({ path: '/login', query: { redirect: to.fullPath } });
});

// pages/account.vue
definePageMeta({ middleware: 'auth' });

// middleware/analytics.global.ts — суффикс .global: на каждый переход
export default defineNuxtRouteMiddleware((to) => {
  if (import.meta.client) trackPageView(to.fullPath);
});
```

Route middleware выполняется **и на сервере** (первый запрос), **и на клиенте** (последующие переходы), поэтому `localStorage` в нём недоступен при SSR — для авторизации используют cookie (`useCookie` работает в обоих окружениях). Возвращают `navigateTo(...)` для редиректа или `abortNavigation()`. Не путать с **server middleware** (`server/middleware/`) — это обработчики Nitro на каждый HTTP-запрос (логирование, заголовки).

В витрине MiniCloud middleware нет: обе страницы публичные, а вход живёт в отдельном приложении — панели.

## Ошибки: createError и error.vue

```ts
// В странице: 404, если сущности нет
const { data: plan } = await useAsyncData(`plan-${id}`, () => $fetch<Plan>(`/api/v1/plans/${id}`));
if (!plan.value) {
  throw createError({ statusCode: 404, statusMessage: 'Plan not found', fatal: true });
}

// В server route
throw createError({ statusCode: 422, statusMessage: 'Invalid body', data: issues });
```

```vue
<!-- error.vue в корне — полноэкранная страница ошибки -->
<script setup lang="ts">
import type { NuxtError } from '#app';
const props = defineProps<{ error: NuxtError }>();
const handleClear = () => clearError({ redirect: '/' });
</script>

<template>
  <h1>{{ error.statusCode }}</h1>
  <p>{{ error.statusMessage }}</p>
  <button @click="handleClear">На главную</button>
</template>
```

- При SSR `createError` в странице выставит правильный HTTP-статус ответа (важно для SEO: 404, а не 200 с текстом «не найдено»).
- На клиенте полноэкранная ошибка — только с `fatal: true`; иначе используй `showError()`.
- `NuxtErrorBoundary` — локальная граница ошибок для куска страницы.
- `clearError({ redirect })` — сбросить ошибку и уйти.

В MiniCloud `error.vue` нет; ошибка загрузки тарифов обрабатывается мягко: `useAsyncData` вернёт `error`, и страница покажет «Plans are unavailable right now» вместо падения.

## Nuxt 4 кратко

Nuxt 4 вышел в 2025 году, большинство изменений было доступно заранее через `future.compatibilityVersion: 4` в Nuxt 3.

- Новая структура по умолчанию: код приложения в **`app/`** (`app/pages`, `app/components`, `app/app.vue`), а `server/`, `public/`, `shared/` — в корне. Чище разделение и быстрее watcher.
- Папка **`shared/`** — код и типы, общие для app и server.
- Data fetching: `data` из `useAsyncData`/`useFetch` — `shallowRef` по умолчанию (меньше накладных расходов, но глубокие мутации не триггерят), значение по умолчанию `undefined` вместо `null`, вызовы с одним ключом разделяют одни и те же ref'ы, данные очищаются при уходе со страницы.
- Отдельные TypeScript-проекты для app, server, shared — точнее типы.
- Unhead v2, изменения в именовании компонентов, удаление устаревших API.

Миграция для MiniCloud небольшая: перенести `pages`, `components`, `composables`, `utils`, `app.vue` в `app/` и проверить сравнения `data.value === null`.

## В MiniCloud

- [apps/site/nuxt.config.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/site/nuxt.config.ts) — `runtimeConfig` с приватным `apiInternalUrl` и публичным `panelUrl`, глобальные `app.head` и `titleTemplate`, токены через `css`.
- [apps/site/pages/index.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/site/pages/index.vue) — `await useAsyncData('plans', ...)` на SSR, данные из payload при гидратации, `useSeoMeta` с Open Graph, мягкая обработка `error`.
- [apps/site/pages/register.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/site/pages/register.vue) — форма отправляется только из браузера через api-client (то есть фактически `$fetch`-сценарий в обработчике), `reactive` для полей, ошибки из `ApiClientError.body.details`, ссылка на панель из `runtimeConfig.public`.
- [`apps/site/server/api/v1/[...path].ts`](https://github.com/ScobarDen/minicloud/blob/main/apps/site/server/api/v1/%5B...path%5D.ts) — catch-all Nitro-прокси через `proxyRequest`.
- [apps/site/composables/useApi.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/site/composables/useApi.ts) — разный `baseUrl` для сервера и клиента через `import.meta.server`.
- [apps/site/components/PlanCard.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/site/components/PlanCard.vue) и [utils/format.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/site/utils/format.ts) — презентационный компонент и чистые хелперы, тестируемые без Nuxt.
- [apps/site/Dockerfile](https://github.com/ScobarDen/minicloud/blob/main/apps/site/Dockerfile) — runtime-образ содержит только `.output`: Nitro бандлит сервер и нужные зависимости, `node_modules` workspace не нужен.

Чего нет и что бы добавил: `routeRules` со `swr` для главной, `error.vue` с правильным 404, `layouts/default.vue` вместо разметки в `app.vue`, health-маршрут `server/api/health.get.ts` для проб оркестратора, кэширование ответа тарифов в Nitro (`defineCachedEventHandler`).

## Вопросы на собеседовании

::: details Зачем Nuxt, если есть Vue?
Vue — библиотека для UI, Nuxt — фреймворк поверх: SSR/SSG/гибридный рендеринг для SEO и быстрого первого экрана, файловый роутинг, автоимпорты, серверные маршруты на Nitro, управление мета-тегами, конвенции структуры. Для приложения за логином без SEO хватит обычного Vue + Vite.
:::

::: details Как работает SSR в Nuxt?
На запрос Nitro создаёт новый экземпляр Vue-приложения, выполняет `setup` страниц, дожидается `useAsyncData`, рендерит в HTML и вкладывает в страницу payload с данными и состоянием. Браузер показывает HTML сразу, затем грузит JS, создаёт приложение, берёт данные из payload и гидратирует DOM. Дальнейшие переходы — уже клиентский рендеринг.
:::

::: details Что такое hydration mismatch и откуда он берётся?
Расхождение HTML с сервера и результата клиентского рендера при гидратации. Причины: даты, случайные значения, браузерные API в рендере, разный часовой пояс, невалидная вложенность HTML, данные, загруженные через `$fetch` дважды и пришедшие разными. Чинят переносом в `onMounted`, `ClientOnly`, передачей значений через payload.
:::

::: details useFetch vs useAsyncData vs $fetch?
`$fetch` — просто HTTP-клиент, не передаёт данные с сервера на клиент; для обработчиков событий и серверного кода. `useAsyncData` — SSR-безопасная обёртка над любой асинхронной функцией с ключом, данные идут через payload. `useFetch` — `useAsyncData` + `$fetch` с автоматическим ключом и реактивными параметрами URL.
:::

::: details Почему запрос выполняется дважды?
Потому что `$fetch` вызвали прямо в `setup`: на сервере он выполнился при SSR, но результат не сохранился в payload, и в браузере `setup` запустился снова. Нужно обернуть в `useAsyncData` или использовать `useFetch` — тогда клиент возьмёт данные из payload.
:::

::: details Что делают опции lazy и server: false?
`lazy: true` не блокирует навигацию ожиданием данных: страница рендерится сразу, а ты показываешь состояние загрузки. `server: false` выполняет запрос только в браузере — например, для данных, которым нужен токен из `localStorage` или которые не важны для SEO. При этом на SSR данных не будет.
:::

::: details Зачем useState, если есть ref?
`ref` на уровне модуля на сервере — общий для всех запросов, это утечка данных между пользователями. `useState` создаёт состояние в рамках запроса, сериализует его в payload и восстанавливает на клиенте, и при этом шарит его между компонентами по ключу. Для сложной логики — Pinia, которая решает ту же проблему.
:::

::: details Чем приватный runtimeConfig отличается от public?
Приватные ключи доступны только на сервере и никогда не попадают в браузер — туда секреты и внутренние URL. `public` сериализуется в HTML и виден всем. Оба переопределяются переменными окружения `NUXT_*` при запуске, так что один образ работает во всех окружениях.
:::

::: details Что такое Nitro?
Серверный движок Nuxt на базе h3. Даёт server routes в `server/api`, server middleware, кэширование, хранилище, плагины и собирает сервер в самодостаточный бандл под разные платформы — Node, edge, serverless. В MiniCloud на нём сделан прокси `/api/v1/**` в бэкенд.
:::

::: details Зачем проксировать API через Nuxt, а не ходить из браузера напрямую?
Один origin — не нужен CORS. Внутренний адрес бэкенда не попадает в бандл. Можно добавить заголовки, кэш, переложить токен из cookie в `Authorization`. При этом прокси должен быть тонким: бизнес-логика остаётся в API, иначе получится второй бэкенд.
:::

::: details Как сделать часть страниц SSG, часть SPA?
Через `routeRules` в `nuxt.config.ts`: `prerender: true` для статических страниц, `ssr: false` для разделов за логином, `swr`/`isr` для кэширования с фоновым обновлением. Это гибридный рендеринг — один проект с разными стратегиями по URL.
:::

::: details Route middleware vs server middleware?
Route middleware (`middleware/`) — навигационные guard'ы Vue-приложения, выполняются на сервере при первой загрузке и на клиенте при переходах; редирект через `navigateTo`. Server middleware (`server/middleware/`) — обработчики Nitro на каждый HTTP-запрос, включая API: логирование, заголовки, контекст.
:::

::: details Как правильно вернуть 404 в Nuxt?
`throw createError({ statusCode: 404, statusMessage: '...', fatal: true })` в `setup` страницы после `useAsyncData`. При SSR ответ получит настоящий HTTP-статус 404, а пользователь увидит `error.vue`. Если просто показать текст «не найдено», поисковик получит 200 и проиндексирует мусорную страницу.
:::

::: details Почему localStorage нельзя использовать в middleware и setup?
Этот код выполняется и на сервере, где нет `window` и `localStorage`. Обращение упадёт при SSR. Для данных, нужных в обоих окружениях, — `useCookie`. Браузерные API — в `onMounted`, под `import.meta.client` или в плагине `.client.ts`.
:::

::: details Что изменилось в Nuxt 4?
Код приложения по умолчанию в `app/`, общий код — в `shared/`, раздельные TS-проекты для app и server. В загрузке данных — `data` стал `shallowRef`, дефолт `undefined` вместо `null`, один ключ разделяет общий ref, данные чистятся при уходе со страницы. Многие изменения можно было включить в Nuxt 3 через `compatibilityVersion: 4`.
:::

## Шпаргалка

- Nuxt = Vue + SSR/SSG/гибрид + файловый роутинг + автоимпорты + Nitro.
- `setup` выполняется на сервере и на клиенте; данные — через payload.
- Mismatch: даты, random, `window`, таймзона, невалидный HTML, `$fetch` в setup.
- `useAsyncData(key, fn)` — любая функция; `useFetch(url)` — с авто-ключом; `$fetch` — в обработчиках.
- `lazy` — не блокировать навигацию; `server: false` — только клиент; `watch` — перезапуск.
- `useState` — SSR-безопасное состояние; глобальный `ref` в модуле на сервере — утечка между пользователями.
- `routeRules`: `prerender`, `swr`, `isr`, `ssr: false`.
- `runtimeConfig`: приватное только на сервере, `public` — всем; переопределение `NUXT_*`.
- Nitro: `server/api/x.get.ts`, `defineEventHandler`, `proxyRequest`, `createError`.
- `useSeoMeta` для мета-тегов, `useHead` для остального, `titleTemplate` в конфиге.
- Route middleware — guard'ы (клиент + сервер), server middleware — на каждый HTTP-запрос.
- Nuxt 4: `app/`, `shared/`, `shallowRef` для data, `undefined` по умолчанию.

## Почитать

- [nuxt.com: Docs](https://nuxt.com/docs)
- [nuxt.com: Rendering Modes](https://nuxt.com/docs/guide/concepts/rendering)
- [nuxt.com: Data Fetching](https://nuxt.com/docs/getting-started/data-fetching)
- [Nitro](https://nitro.build/)
- [vuejs.org: Server-Side Rendering](https://vuejs.org/guide/scaling-up/ssr.html)
