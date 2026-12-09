# Как работает браузер

Fullstack-разработчик отвечает за то, что пользователь видит на экране, а это зависит не только от фреймворка, но и от того, как браузер превращает байты в пиксели. На собеседовании спросят: что происходит после ввода URL, чем `defer` отличается от `async`, что такое reflow, как работает всплытие событий, где хранить токен, чем SSR отличается от CSR и что такое Core Web Vitals.

## От HTML до пикселей: конвейер рендеринга

Браузер получает HTML и проходит фиксированный конвейер (rendering pipeline). Каждый шаг можно «сломать» по-своему, поэтому знать порядок обязательно.

```mermaid
flowchart LR
  HTML["HTML (байты)"] --> DOM["DOM-дерево"]
  CSS["CSS"] --> CSSOM["CSSOM"]
  DOM --> RT["Render tree"]
  CSSOM --> RT
  RT --> L["Layout (reflow)"]
  L --> P["Paint"]
  P --> C["Composite (GPU)"]
  JS["JavaScript"] -. "меняет" .-> DOM
  JS -. "меняет" .-> CSSOM
```

1. **Парсинг HTML → DOM** (Document Object Model). Байты → символы → токены → узлы → дерево. Парсер инкрементальный: начинает строить DOM, не дождавшись конца документа.
2. **CSS → CSSOM** (CSS Object Model). Дерево стилей с каскадом. CSS **блокирует рендер** (render-blocking): браузер не рисует страницу, пока не построен CSSOM, иначе была бы вспышка нестилизованного контента (FOUC).
3. **Render tree** — DOM + CSSOM, только видимые узлы. `display: none` в дерево не попадает, `visibility: hidden` — попадает (место занимает, но не рисуется). `<head>`, `<script>` тоже не попадают.
4. **Layout (reflow)** — вычисление геометрии: ширина, высота, координаты каждого бокса.
5. **Paint** — заливка пикселей по слоям: текст, цвета, тени, рамки.
6. **Composite** — сборка слоёв на GPU в итоговый кадр. Слои создаются для `transform`, `opacity` с анимацией, `will-change`, `video`, `canvas`.

::: tip Как сказать на собесе
«Что происходит после ввода URL»: DNS → TCP → TLS → HTTP-запрос → ответ HTML → парсинг в DOM, параллельно загрузка CSS в CSSOM, скрипты по атрибутам → render tree → layout → paint → composite. Дальше JS и события могут вызывать повторные layout/paint. Сетевую часть подробно — в [HTTP](/backend/http).
:::

### Critical rendering path

Критический путь рендеринга (critical rendering path, CRP) — минимальная цепочка ресурсов, без которых не будет первого кадра: HTML, блокирующий CSS, синхронные скрипты в `<head>`. Оптимизация CRP — это:

- меньше критических ресурсов (лишний CSS — в отдельный файл с `media`, скрипты — `defer`);
- меньше байтов (минификация, сжатие brotli/gzip);
- меньше round-trip'ов (`preload`, `preconnect`, HTTP/2).

```html
<link rel="preconnect" href="https://cdn.example.com" />
<link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="/print.css" media="print" />
```

`media="print"` — стиль скачается, но не заблокирует рендер на экране.

### Блокирующие скрипты: defer, async, module

Обычный `<script src>` **останавливает парсер**: браузер скачивает файл, выполняет его, и только потом продолжает разбирать HTML. Скрипт может вызвать `document.write`, поэтому парсер обязан ждать.

| Атрибут         | Загрузка         | Выполнение                            | Порядок             | Когда                                    |
| --------------- | ---------------- | ------------------------------------- | ------------------- | ---------------------------------------- |
| нет             | блокирует парсер | сразу                                 | по порядку          | почти никогда в `<head>`                 |
| `async`         | параллельно      | как только скачался (прерывая парсер) | **не гарантирован** | независимые скрипты: аналитика, счётчики |
| `defer`         | параллельно      | после парсинга, до `DOMContentLoaded` | по порядку          | основной код приложения                  |
| `type="module"` | параллельно      | как `defer` по умолчанию              | по порядку          | ES-модули; с `async` — как async         |

```html
<script defer src="/app.js"></script>
<script async src="https://analytics.example.com/a.js"></script>
<script type="module" src="/src/main.ts"></script>
```

Модульные скрипты ведут себя как `defer`, работают в strict mode, имеют свою область видимости и грузятся с CORS. Именно так Vite подключает точку входа в обоих SPA MiniCloud.

::: warning Подводный камень
`DOMContentLoaded` — DOM построен (defer-скрипты выполнены), картинки могут ещё грузиться. `load` — загружено всё, включая картинки и iframe. Вешать инициализацию UI на `load` — медленно.
:::

### Reflow vs repaint

- **Reflow (layout)** — пересчёт геометрии. Дорого: изменение одного элемента может пересчитать соседей и предков.
- **Repaint** — перерисовка пикселей без изменения геометрии (цвет, фон, тень).
- **Composite only** — только перекомпоновка слоёв. Самое дешёвое: `transform`, `opacity`.

| Что меняешь                                                                           | Layout | Paint | Composite |
| ------------------------------------------------------------------------------------- | ------ | ----- | --------- |
| `width`, `height`, `margin`, `padding`, `top`, `font-size`, добавление/удаление узлов | да     | да    | да        |
| `color`, `background`, `box-shadow`, `visibility`                                     | нет    | да    | да        |
| `transform`, `opacity`                                                                | нет    | нет   | да        |

**Принудительный синхронный layout (forced synchronous layout, layout thrashing)** — когда ты чередуешь запись стилей и чтение геометрии. Чтение `offsetHeight`, `getBoundingClientRect()`, `scrollTop`, `getComputedStyle()` заставляет браузер сразу пересчитать layout.

```ts
// Плохо: на каждой итерации запись → чтение → принудительный reflow
for (const el of items) {
  el.style.width = `${container.offsetWidth / 2}px`;
}

// Хорошо: сначала читаем, потом пишем пачкой
const half = container.offsetWidth / 2;
for (const el of items) el.style.width = `${half}px`;

// Анимации — через requestAnimationFrame, перед следующим кадром
requestAnimationFrame(() => {
  panel.style.transform = 'translateX(100px)';
});
```

Фреймворки (React, Vue) батчат изменения DOM, поэтому thrashing чаще появляется в ручном коде: drag-n-drop, виртуальные списки, замеры в `useLayoutEffect` / `onMounted`.

## События DOM

### Фазы: capture → target → bubble

Событие проходит три фазы:

1. **Capture (погружение)** — от `window` вниз к целевому элементу.
2. **Target** — на самом элементе.
3. **Bubble (всплытие)** — обратно вверх до `window`.

```ts
parent.addEventListener('click', () => console.log('parent capture'), { capture: true });
parent.addEventListener('click', () => console.log('parent bubble'));
child.addEventListener('click', () => console.log('child'));
// Клик по child: parent capture → child → parent bubble
```

`event.target` — где реально кликнули (самый глубокий элемент). `event.currentTarget` — элемент, на котором висит текущий обработчик. Не все события всплывают: `focus`, `blur`, `mouseenter`, `load` — нет (зато всплывают `focusin`/`focusout`).

### Делегирование событий

Делегирование (event delegation) — один обработчик на предке вместо сотни на детях. Работает за счёт всплытия. Плюсы: меньше памяти, работает для динамически добавленных элементов.

```ts
table.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
  if (!button || !table.contains(button)) return;
  const { action, id } = button.dataset;
  void runAction(action!, id!);
});
```

React исторически сам делает делегирование: с React 17 обработчики вешаются на корневой контейнер (`#root`), а не на `document`.

### preventDefault vs stopPropagation

| Метод                        | Что делает                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `preventDefault()`           | отменяет **действие браузера по умолчанию**: отправку формы, переход по ссылке, установку галочки. Событие продолжает всплывать |
| `stopPropagation()`          | останавливает **распространение** к следующим элементам. Действие по умолчанию выполнится                                       |
| `stopImmediatePropagation()` | плюс не вызывает другие обработчики на этом же элементе                                                                         |
| `{ passive: true }`          | обещание не вызывать `preventDefault`; браузер может скроллить не дожидаясь JS                                                  |

Во Vue это модификаторы `@submit.prevent` и `@click.stop` — в панели MiniCloud все формы используют `@submit.prevent="submit"`, чтобы страница не перезагружалась.

::: warning Подводный камень
`stopPropagation` ломает делегирование и аналитику, которые слушают выше. Используй его точечно, например чтобы клик внутри модалки не закрывал её через обработчик на подложке.
:::

## Хранилища в браузере

|              | Cookies                                                          | localStorage          | sessionStorage               | IndexedDB                                 |
| ------------ | ---------------------------------------------------------------- | --------------------- | ---------------------------- | ----------------------------------------- |
| Объём        | ~4 КБ на cookie                                                  | ~5–10 МБ на origin    | ~5 МБ                        | сотни МБ и больше (квота от диска)        |
| Время жизни  | `Expires`/`Max-Age` или до закрытия браузера                     | бессрочно             | до закрытия вкладки          | бессрочно                                 |
| Видимость    | origin + `Domain`/`Path`, **уходит на сервер с каждым запросом** | origin, все вкладки   | origin + одна вкладка        | origin, все вкладки                       |
| API          | `document.cookie` (строка), сервер через `Set-Cookie`            | синхронный, строки    | синхронный, строки           | асинхронный, объекты, индексы, транзакции |
| Доступ из JS | да, кроме `HttpOnly`                                             | да                    | да                           | да (и из Worker'ов)                       |
| Типичное     | сессия, refresh token (`HttpOnly; Secure; SameSite`)             | настройки, язык, тема | черновик формы, шаги визарда | офлайн-данные, кэш, файлы                 |

```ts
localStorage.setItem('minicloud.panel.locale', 'ru');
const locale = localStorage.getItem('minicloud.panel.locale');

window.addEventListener('storage', (e) => {
  // срабатывает в ДРУГИХ вкладках того же origin
  if (e.key === 'minicloud.panel.accessToken' && e.newValue === null) logoutLocally();
});
```

::: warning Где хранить токены
Всё, что лежит в `localStorage`, может прочитать любой JS на странице, включая внедрённый через XSS. Самый безопасный вариант — refresh token в `HttpOnly; Secure; SameSite=Strict` cookie (JS его не видит), access token — в памяти. Но тогда нужна защита от CSRF. MiniCloud хранит оба токена в `localStorage` ради простоты — это честный компромисс, о котором стоит сказать на собесе. Подробнее — [Аутентификация и безопасность](/backend/auth-security).
:::

## Web Workers и Service Worker

JS в браузере выполняется в **одном главном потоке** (main thread) вместе с layout и paint. Тяжёлый цикл на 300 мс = 300 мс замёрзшего интерфейса.

**Web Worker** — отдельный поток без доступа к DOM. Общение через `postMessage` (данные копируются structured clone, либо передаются `Transferable`).

```ts
// main.ts
const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
worker.postMessage(hugeCsvText);
worker.onmessage = (e: MessageEvent<Row[]>) => render(e.data);

// parse.worker.ts
self.onmessage = (e: MessageEvent<string>) => {
  self.postMessage(parseCsv(e.data));
};
```

Когда: парсинг больших файлов, криптография, сжатие картинок, поиск по большим массивам. Есть ещё `SharedWorker` (один на несколько вкладок).

**Service Worker** — прокси между страницей и сетью, живёт отдельно от вкладки. Перехватывает `fetch`, умеет кэшировать (Cache API), работает офлайн, получает push-уведомления. Основа PWA. Работает только по HTTPS (кроме localhost), у него свой жизненный цикл: install → activate → fetch.

```ts
self.addEventListener('fetch', (event: FetchEvent) => {
  event.respondWith(caches.match(event.request).then((hit) => hit ?? fetch(event.request)));
});
```

::: warning Подводный камень
Кривой Service Worker кэширует старый `index.html`, и пользователи не видят новый деплой. Всегда продумывай стратегию обновления (`skipWaiting`, версия кэша).
:::

## Производительность

### Core Web Vitals

Три метрики Google, по которым оценивают реальный пользовательский опыт (и учитывают в поиске):

| Метрика                             | Что меряет                                                                   | Хорошо   | Чем лечить                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------- |
| **LCP** (Largest Contentful Paint)  | когда отрисован самый большой элемент в вьюпорте (герой-картинка, заголовок) | ≤ 2.5 с  | SSR, preload главной картинки, `fetchpriority="high"`, CDN, меньше блокирующего CSS/JS       |
| **INP** (Interaction to Next Paint) | задержка от взаимодействия до следующего кадра (худшая за визит)             | ≤ 200 мс | дробить длинные задачи, меньше JS, `useTransition`, Web Worker, дебаунс                      |
| **CLS** (Cumulative Layout Shift)   | насколько «прыгает» вёрстка                                                  | ≤ 0.1    | `width`/`height` у картинок, `aspect-ratio`, резервировать место под баннеры, `font-display` |

INP заменил FID (First Input Delay) в марте 2024: FID мерил только задержку **первого** ввода, INP — все взаимодействия. Ещё полезные метрики: TTFB (Time to First Byte), FCP (First Contentful Paint), TBT (Total Blocking Time, лабораторная). Меряют в Lighthouse (лаборатория) и через `web-vitals` / CrUX (реальные пользователи, RUM).

### Lazy loading

```html
<img src="/plan.png" loading="lazy" width="320" height="180" alt="Тариф Starter" />
<iframe src="https://example.com/map" loading="lazy"></iframe>
```

Не ставь `loading="lazy"` на LCP-картинку первого экрана — это ухудшит LCP.

### Code splitting и tree shaking

**Code splitting** — разбиение бандла на чанки, которые грузятся по требованию. Делается через динамический `import()`:

```ts
// apps/panel/src/router.ts — каждый view в своём чанке
{ path: '/order', name: 'order', component: () => import('./views/OrderView.vue') },
```

В React то же самое — `React.lazy(() => import('./ReportPage'))` + `Suspense`.

**Tree shaking** — удаление неиспользуемых экспортов при сборке. Работает на статическом анализе ES-модулей (`import`/`export`), поэтому:

- CommonJS (`require`) шейкается плохо;
- побочные эффекты при импорте мешают — пакет должен объявить `"sideEffects": false` в `package.json`;
- `import _ from 'lodash'` тянет всё, `import debounce from 'lodash-es/debounce'` — только нужное.

### Бандлеры: Vite vs Webpack

|                   | Webpack                                      | Vite                                                                       |
| ----------------- | -------------------------------------------- | -------------------------------------------------------------------------- |
| Dev-сервер        | собирает весь граф модулей в бандл до старта | отдаёт исходники как **нативные ES-модули**, браузер сам их запрашивает    |
| Старт dev         | растёт с размером проекта                    | почти мгновенный: собирается только открытая страница                      |
| HMR               | пересборка затронутого чанка                 | замена одного модуля, скорость не зависит от размера                       |
| Зависимости в dev | в общем бандле                               | пре-бандлинг `node_modules` через esbuild один раз                         |
| Production        | сам Webpack                                  | Rollup (Vite до 7), **Rolldown** (Rust-порт Rollup, по умолчанию с Vite 8) |
| Конфиг            | гибкий, многословный (loaders, plugins)      | минимальный, плагины совместимы с Rollup                                   |

Почему Vite быстрый: в dev он не бандлит твой код вообще — браузер грузит `/src/main.ts` как ES-модуль, Vite на лету трансформирует только запрошенный файл (esbuild для TS — в десятки раз быстрее tsc, потому что просто стирает типы). В production бандлинг всё равно нужен: тысячи мелких модулей по сети — это водопад запросов.

::: tip
Vite не проверяет типы — только стирает их. Поэтому в MiniCloud отдельный скрипт `typecheck` (`vue-tsc --noEmit` в panel, `tsc --noEmit` в support).
:::

## CSR, SSR, SSG, ISR и гидратация

| Подход                                    | Где рендерится HTML            | Когда             | Плюсы                                              | Минусы                                                         | Пример                                 |
| ----------------------------------------- | ------------------------------ | ----------------- | -------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------- |
| **CSR** (Client-Side Rendering)           | в браузере                     | при каждом заходе | простой хостинг (статика), богатая интерактивность | пустой HTML для SEO, медленный первый экран, LCP зависит от JS | panel, support                         |
| **SSR** (Server-Side Rendering)           | на сервере                     | на каждый запрос  | SEO, быстрый FCP/LCP, актуальные данные            | нужен Node-сервер, нагрузка на сервер, гидратация              | site (Nuxt)                            |
| **SSG** (Static Site Generation)          | при сборке                     | один раз          | максимально быстро, CDN                            | данные устаревают до пересборки                                | документация, этот учебник (VitePress) |
| **ISR** (Incremental Static Regeneration) | при сборке + фоново на сервере | раз в N секунд    | скорость SSG + свежесть                            | сложнее инфраструктура, данные отстают на N                    | каталоги, блоги                        |

**Гидратация (hydration)** — браузер получил готовый HTML с сервера, загрузил JS того же приложения, и фреймворк «оживляет» существующую разметку: проходит по DOM, навешивает обработчики, восстанавливает состояние из сериализованного payload. Он не перерисовывает DOM с нуля. Если HTML с сервера не совпал с тем, что отрендерил клиент, — **hydration mismatch** (подробно в [Nuxt](/frontend/nuxt)).

```mermaid
sequenceDiagram
  participant B as Браузер
  participant N as "Nuxt (Nitro)"
  participant A as "api (NestJS)"
  B->>N: GET /
  N->>A: GET /api/v1/plans (внутренняя сеть)
  A-->>N: JSON
  N-->>B: HTML с тарифами + payload
  Note over B: FCP/LCP: тарифы уже видны
  B->>B: загрузка JS, гидратация
  Note over B: страница интерактивна
```

Когда что:

- **SEO и первый экран важны, данные публичные** → SSR/SSG (витрина, лендинги, блог).
- **Всё за логином, много интерактива** → CSR SPA (панель управления, админка). Поисковикам туда не нужно.
- **Контент редко меняется** → SSG; меняется, но не на каждый запрос → ISR/SWR.

Ещё термины для собеса: **streaming SSR** (HTML отдаётся кусками по мере готовности), **partial/selective hydration** и **islands** (гидратируются только интерактивные части — Astro), **resumability** (Qwik: состояние сериализуется так, что гидратация не нужна).

## Безопасность на фронте

### Same-origin policy и CORS

**Origin** = схема + хост + порт. `http://localhost:8081` и `http://localhost:3000` — разные origin. **Same-origin policy** запрещает JS читать ответы с чужого origin (отправить запрос можно, прочитать ответ — нет).

**CORS** (Cross-Origin Resource Sharing) — способ сервера разрешить чужому origin читать ответы. Важно: CORS **проверяет браузер**, а не сервер. Curl и Postman CORS не волнует.

- **Простой запрос** (GET/POST с простыми заголовками и `Content-Type` из `text/plain`, `multipart/form-data`, `application/x-www-form-urlencoded`) — уходит сразу, браузер смотрит на `Access-Control-Allow-Origin` в ответе.
- **Preflight** — для `PUT`/`DELETE`, `application/json`, кастомных заголовков (`Authorization`, `Idempotency-Key`) браузер сначала шлёт `OPTIONS` и ждёт `Access-Control-Allow-Methods`/`-Headers`.
- **С cookie** — `fetch(url, { credentials: 'include' })` + сервер отвечает `Access-Control-Allow-Credentials: true` и **конкретный** origin, не `*`.

```http
OPTIONS /api/v1/servers HTTP/1.1
Origin: https://panel.example.com
Access-Control-Request-Method: POST
Access-Control-Request-Headers: authorization, content-type, idempotency-key

HTTP/1.1 204 No Content
Access-Control-Allow-Origin: https://panel.example.com
Access-Control-Allow-Methods: GET, POST, DELETE
Access-Control-Allow-Headers: authorization, content-type, idempotency-key
Access-Control-Max-Age: 600
```

В MiniCloud CORS не нужен вообще: nginx раздаёт SPA и проксирует `/api` на api, Vite в dev делает то же. Для браузера всё — один origin.

### XSS

**XSS** (Cross-Site Scripting) — внедрение чужого JS на твою страницу. Виды: stored (из БД), reflected (из URL), DOM-based (клиентский код сам вставляет данные в DOM).

```ts
// Уязвимо
el.innerHTML = `Привет, ${user.name}`;
// Безопасно
el.textContent = `Привет, ${user.name}`;
```

React и Vue экранируют интерполяцию по умолчанию. Опасные лазейки: `dangerouslySetInnerHTML` в React, `v-html` во Vue, `href={userUrl}` с `javascript:`-схемой, `eval`, `new Function`. Если HTML нужен — санитайзер (DOMPurify).

### CSP

**CSP** (Content Security Policy) — заголовок, который говорит браузеру, откуда разрешено грузить и выполнять ресурсы. Даже если XSS случился, инлайн-скрипт не выполнится.

```http
Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-r4nd0m'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'
```

`frame-ancestors 'none'` защищает от clickjacking (встраивания твоей страницы в чужой iframe). Начинать удобно с `Content-Security-Policy-Report-Only`.

### CSRF

**CSRF** (Cross-Site Request Forgery) — чужой сайт заставляет браузер отправить запрос к твоему с твоими cookie. Защита: `SameSite=Lax/Strict` у cookie, CSRF-токен, проверка `Origin`. Если авторизация через заголовок `Authorization: Bearer` (как в MiniCloud), CSRF не страшен: чужой сайт не знает токен и не может его добавить. Зато такой токен уязвим к XSS. Это и есть главный компромисс «cookie vs localStorage».

## Доступность (a11y)

Доступность (accessibility, a11y) — чтобы интерфейсом могли пользоваться люди со скринридером, с клавиатуры, с плохим зрением. Это ещё и SEO, и автотесты (Testing Library ищет по ролям).

- **Семантика прежде ARIA.** `button` вместо `div` с `onClick`: кнопка сама фокусируется, нажимается Enter/Space, объявляется скринридером. Первое правило ARIA — не используй ARIA, если есть нативный элемент.
- **Подписи.** У каждого `input` — `label` (обёрткой или `for`/`id`), у иконок-кнопок — `aria-label`, у картинок — `alt` (пустой `alt=""` для декоративных).
- **ARIA-атрибуты**: `role`, `aria-label`, `aria-labelledby`, `aria-describedby` (связь поля с ошибкой), `aria-expanded`, `aria-live="polite"` (объявить появившееся сообщение), `aria-invalid`.
- **Фокус.** Видимый `:focus-visible` (никогда `outline: none` без замены), логичный порядок Tab, `tabindex="0"` чтобы сделать фокусируемым, `tabindex="-1"` для программного фокуса. В модалке — ловушка фокуса (focus trap) и возврат фокуса на кнопку открытия.
- **Контраст** текста не меньше 4.5:1 (WCAG AA).

```html
<label for="name">Имя сервера</label>
<input id="name" aria-describedby="name-hint" aria-invalid="true" />
<p id="name-hint">3–32 символа: латиница, цифры, дефис</p>
<p role="alert">Имя уже занято</p>
```

## Живые данные: SSE и WebSocket в браузере

|                 | EventSource (SSE)                                | WebSocket                             |
| --------------- | ------------------------------------------------ | ------------------------------------- |
| Направление     | сервер → клиент                                  | двустороннее                          |
| Протокол        | обычный HTTP, `text/event-stream`                | свой протокол после `Upgrade`         |
| Формат          | текст (`data: ...\n\n`)                          | текст и бинарные фреймы               |
| Переподключение | **автоматическое**, `Last-Event-ID`              | вручную                               |
| Заголовки       | нельзя задать свои (нет `Authorization`)         | тоже нельзя в браузерном API          |
| Прокси          | нужно выключить буферизацию                      | нужна поддержка Upgrade               |
| Когда           | уведомления, статусы, ленты, стриминг ответа LLM | чаты, совместное редактирование, игры |

```ts
const es = new EventSource('/api/v1/servers/stream?access_token=...');
es.onmessage = (e: MessageEvent<string>) => apply(JSON.parse(e.data));
es.addEventListener('server-status', (e) => {}); // именованное событие "event: server-status"
es.onerror = () => {
  // readyState: CONNECTING (0) — браузер сам переподключается, CLOSED (2) — сдался
};
es.close();

const ws = new WebSocket('wss://chat.example.com/ws');
ws.onopen = () => ws.send(JSON.stringify({ type: 'subscribe', room: 'r1' }));
ws.onmessage = (e) => handle(JSON.parse(e.data));
ws.onclose = (e) => scheduleReconnect(e.code);
```

::: warning Подводный камень
У браузера лимит ~6 соединений на origin по HTTP/1.1. Каждая вкладка с SSE занимает одно навсегда — на 7-й вкладке всё встанет. Решение: HTTP/2 (мультиплексирование) или один поток на все вкладки через `SharedWorker`/`BroadcastChannel`.
:::

## В MiniCloud

- [apps/panel/index.html](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/index.html) — пустой `div#app` и `script type="module"`: классический CSR. Поисковик увидит пустую страницу, и это нормально — панель за логином.
- [apps/panel/src/router.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/router.ts) — code splitting: `LoginView`, `OrderView`, `ServerView` грузятся через `() => import(...)`, а стартовый `ServersView` — статически, чтобы главный экран не ждал лишний чанк.
- [apps/panel/nginx.conf](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/nginx.conf) — `/assets/` с `Cache-Control: public, immutable` на год (у файлов хеш в имени), прокси `/api` в тот же origin (нет CORS), `proxy_buffering off` для SSE, `try_files $uri /index.html` для history-роутинга.
- [apps/panel/src/stores/servers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/servers.ts) — `EventSource` с токеном в query (`connectStream`), различение `CONNECTING` и `CLOSED` в `onerror`: в первом случае браузер переподключится сам, во втором — истёк токен, нужен refresh и новый поток.
- [apps/site/pages/index.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/site/pages/index.vue) — SSR: тарифы есть в HTML для поисковиков, `useSeoMeta` даёт Open Graph для превью ссылок.
- [docs/adr/0007-live-statuses-via-sse.md](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0007-live-statuses-via-sse.md) — почему SSE, а не WebSocket или polling, и компромисс с токеном в URL.
- В панели `localStorage` хранит токены и выбранный язык ([i18n.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/i18n.ts)).

Чего нет и что бы улучшил: CSP-заголовка в nginx.conf (добавил бы `Content-Security-Policy` с `default-src 'self'`), Service Worker (панели офлайн не нужен), замера Web Vitals (подключил бы `web-vitals` и отправку в observability), синхронизации логаута между вкладками через событие `storage`.

## Вопросы на собеседовании

::: details Что происходит, когда ты вводишь URL и нажимаешь Enter?
DNS-резолв домена в IP, TCP-рукопожатие, TLS-рукопожатие, HTTP-запрос, ответ с HTML. Браузер парсит HTML в DOM, по ходу находит CSS (строит CSSOM, это блокирует рендер) и скрипты (синхронные блокируют парсер, `defer`/`module` — нет). DOM + CSSOM → render tree → layout → paint → composite. Дальше JS может менять DOM и вызывать повторные layout/paint.
:::

::: details Чем отличаются async и defer?
Оба грузят скрипт параллельно с парсингом. `async` выполняется сразу после загрузки, прерывая парсер, и порядок между async-скриптами не гарантирован. `defer` выполняется после разбора всего HTML, до `DOMContentLoaded`, строго в порядке подключения. `type="module"` по умолчанию ведёт себя как `defer`. Основной код — `defer`/module, независимая аналитика — `async`.
:::

::: details Что такое reflow и repaint, что дороже, как избежать?
Reflow — пересчёт геометрии (размеры, позиции), repaint — перерисовка пикселей без изменения геометрии. Reflow дороже и тянет за собой repaint. Избегать: анимировать `transform`/`opacity` (только composite), не чередовать чтение геометрии и запись стилей в цикле, батчить изменения, использовать `requestAnimationFrame`, менять класс, а не десять inline-стилей.
:::

::: details Почему CSS блокирует рендер, а JS — парсинг?
Без CSSOM браузер нарисует страницу без стилей, а потом перерисует — это FOUC, поэтому рендер ждёт CSS. Синхронный JS может вызвать `document.write` или прочитать стили, поэтому парсер останавливается, а скрипт ещё и ждёт загрузки предшествующего CSS. Решение — `defer`/`module` для скриптов, критический CSS инлайном, остальное — асинхронно.
:::

::: details Расскажи про фазы события и делегирование.
Capture — сверху вниз от `window` до цели, target, bubble — обратно вверх. По умолчанию обработчики работают на всплытии, `{ capture: true }` — на погружении. Делегирование — один обработчик на родителе, который через `event.target.closest(...)` определяет, по какому ребёнку кликнули. Экономит память и работает для элементов, добавленных позже.
:::

::: details Чем preventDefault отличается от stopPropagation?
`preventDefault` отменяет действие браузера по умолчанию (submit формы, переход по ссылке), но событие продолжает всплывать. `stopPropagation` останавливает всплытие к предкам, но действие по умолчанию выполнится. Это ортогональные вещи, иногда нужны обе.
:::

::: details Где хранить JWT: localStorage или cookie?
`localStorage` прост и не подвержен CSRF, но читается любым JS — при XSS токен утечёт. `HttpOnly` cookie недоступна из JS, но уходит автоматически, значит нужен `SameSite` и/или CSRF-токен. Распространённая практика: access token в памяти, refresh token в `HttpOnly; Secure; SameSite=Strict` cookie. В MiniCloud оба в `localStorage` — осознанное упрощение для учебного проекта, access живёт 15 минут.
:::

::: details Что такое CORS и кто его проверяет?
Механизм, через который сервер разрешает JS с другого origin читать свои ответы, через заголовки `Access-Control-Allow-*`. Проверяет браузер: запрос может дойти до сервера, но браузер не отдаст ответ JS. Для «непростых» запросов (JSON, `Authorization`, `DELETE`) сначала идёт preflight `OPTIONS`. Самый простой способ не думать о CORS — отдавать фронт и API с одного origin через reverse proxy, как в MiniCloud.
:::

::: details Как защититься от XSS?
Не вставлять пользовательские данные как HTML: `textContent` вместо `innerHTML`, автоэкранирование React/Vue, никаких `v-html`/`dangerouslySetInnerHTML` с непроверенными данными (или DOMPurify). Проверять схему URL в ссылках. CSP без `unsafe-inline` как второй рубеж. Токены — в `HttpOnly` cookie, чтобы XSS не мог их украсть.
:::

::: details Назови Core Web Vitals и как улучшить каждую.
LCP — отрисовка самого большого элемента, цель до 2.5 с: SSR, preload, CDN, меньше блокирующих ресурсов. INP — отзывчивость на взаимодействия, до 200 мс: меньше JS в главном потоке, дробление длинных задач, Web Worker. CLS — сдвиги вёрстки, до 0.1: размеры у картинок, резерв места, аккуратная загрузка шрифтов. INP в 2024 заменил FID.
:::

::: details Почему Vite быстрее Webpack в dev?
Vite не собирает бандл в dev: браузер сам грузит исходники как нативные ES-модули, а Vite трансформирует только запрошенные файлы через esbuild. Зависимости из `node_modules` один раз пре-бандлятся. HMR заменяет один модуль, поэтому не замедляется с ростом проекта. Для production Vite всё равно бандлит — Rollup, а в новых версиях Rolldown.
:::

::: details Что такое tree shaking и почему он может не сработать?
Удаление неиспользуемых экспортов на этапе сборки по статическому графу ES-модулей. Не работает с CommonJS (`require` динамический), с модулями, у которых есть побочные эффекты при импорте, и если пакет не объявил `"sideEffects": false`. Ещё ломается при импорте «всего» через namespace с динамическим доступом по ключу.
:::

::: details CSR vs SSR vs SSG: когда что?
CSR — всё рендерит браузер, удобно для приложений за логином (панель, админка). SSR — HTML на каждый запрос, нужен для SEO и быстрого первого экрана с актуальными данными (витрина). SSG — HTML один раз при сборке, идеально для документации и лендингов. ISR — SSG с фоновой перегенерацией раз в N секунд. В MiniCloud: site — SSR на Nuxt, panel и support — CSR SPA.
:::

::: details Что такое гидратация и почему она может быть дорогой?
Клиентский фреймворк проходит по серверному HTML, навешивает обработчики и восстанавливает состояние, не пересоздавая DOM. Дорогая, потому что надо скачать и выполнить JS всего приложения, даже статичных частей, — страница выглядит готовой, но не реагирует (uncanny valley). Лечат lazy/partial hydration, islands, Server Components.
:::

::: details SSE или WebSocket для уведомлений о статусе?
Если поток односторонний (сервер → клиент), SSE проще: обычный HTTP, авто-переподключение, работает через прокси. WebSocket нужен для двустороннего обмена с низкой задержкой — чат, совместное редактирование. Минус обоих в браузере — нельзя поставить заголовок `Authorization`, поэтому токен идёт в query, cookie или одноразовом тикете.
:::

::: details Зачем Web Worker, если есть async/await?
`async/await` не делает код параллельным: колбэки всё равно выполняются в главном потоке и блокируют рендер, если считают долго. Web Worker — настоящий отдельный поток для CPU-тяжёлой работы, без доступа к DOM, общение через `postMessage`. Service Worker — другое: сетевой прокси для кэша и офлайна.
:::

::: details Как сделать кастомный компонент доступным?
Начать с нативного элемента (`button`, `input`, `select`), если это возможно. Иначе — правильная `role`, управление с клавиатуры (Tab, Enter, Space, стрелки), видимый фокус, `aria-*` состояния (`aria-expanded`, `aria-selected`), подпись через `aria-label`/`aria-labelledby`. Проверить скринридером и axe/Lighthouse.
:::

## Шпаргалка

- Конвейер: HTML → DOM, CSS → CSSOM → render tree → layout → paint → composite.
- CSS блокирует рендер, синхронный JS блокирует парсер. `defer` — по порядку после парсинга, `async` — как скачался, `module` — как defer.
- Layout: размеры/позиции/DOM. Paint: цвета/тени. Composite: `transform`, `opacity` — анимируй только их.
- Layout thrashing — чтение геометрии после записи стилей в цикле.
- Событие: capture → target → bubble. `target` — где кликнули, `currentTarget` — где обработчик.
- `preventDefault` — отмена действия браузера, `stopPropagation` — отмена всплытия.
- Cookie 4 КБ и уходит на сервер; localStorage бессрочно на origin; sessionStorage — вкладка; IndexedDB — асинхронная БД.
- LCP ≤ 2.5 с, INP ≤ 200 мс, CLS ≤ 0.1.
- Vite: ESM в dev без бандла + esbuild; production — Rollup/Rolldown.
- CSR — panel/support, SSR — site, SSG — этот учебник.
- CORS проверяет браузер; preflight `OPTIONS` для JSON и кастомных заголовков; один origin через прокси — CORS не нужен.
- XSS: `innerHTML`, `v-html`, `dangerouslySetInnerHTML`; защита — экранирование, DOMPurify, CSP.
- SSE: односторонний HTTP с авто-реконнектом; WebSocket — двусторонний.

## Почитать

- [MDN: How browsers work / Critical rendering path](https://developer.mozilla.org/en-US/docs/Web/Performance)
- [web.dev: Core Web Vitals](https://web.dev/articles/vitals)
- [learn.javascript.ru: Браузер — документ, события, интерфейсы](https://learn.javascript.ru/)
- [MDN: CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS)
- [Vite: Why Vite](https://vite.dev/guide/why)
- [patterns.dev: Rendering patterns](https://www.patterns.dev/)
