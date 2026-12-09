# Vue 3

Vue — прогрессивный фреймворк с реактивностью на Proxy и шаблонами, которые компилируются в оптимизированные render-функции. На собеседовании спросят: как работает реактивность, `ref` vs `reactive`, почему пропала реактивность после деструктуризации, `computed` vs `watch`, Composition API vs Options API, `v-if` vs `v-show`, слоты, `provide/inject`, Pinia и чем Vue отличается от React. В MiniCloud на Vue 3 + Pinia + vue-i18n написана клиентская панель `apps/panel`, а на Nuxt — витрина `apps/site`.

## Реактивность

### Как это работает: Proxy

Vue 3 оборачивает объект в `Proxy`. При **чтении** свойства внутри эффекта (рендер компонента, `computed`, `watch`) срабатывает ловушка `get` и вызывает `track()` — эффект запоминается как подписчик этого свойства. При **записи** срабатывает `set` → `trigger()` — все подписчики ставятся в очередь на перезапуск.

```ts
// Упрощённая модель
let activeEffect: (() => void) | null = null;
const deps = new WeakMap<object, Map<PropertyKey, Set<() => void>>>();

function reactive<T extends object>(target: T): T {
  return new Proxy(target, {
    get(obj, key, receiver) {
      track(obj, key);
      return Reflect.get(obj, key, receiver);
    },
    set(obj, key, value, receiver) {
      const result = Reflect.set(obj, key, value, receiver);
      trigger(obj, key);
      return result;
    },
  });
}
```

Отличие от Vue 2: там был `Object.defineProperty` на каждое существующее свойство, поэтому Vue 2 не видел добавление новых свойств и изменение массива по индексу (нужен был `Vue.set`). Proxy перехватывает всё: новые ключи, `delete`, индексы массивов, `Map`/`Set`.

::: tip Как сказать на собесе
«Vue отслеживает зависимости автоматически: во время рендера он записывает, какие реактивные свойства прочитаны, и при изменении перерисовывает только компоненты, которые от них зависят. В React наоборот — при изменении state перерисовывается компонент и всё его поддерево, если не мемоизировать».
:::

### ref vs reactive

```ts
import { reactive, ref } from 'vue';

const count = ref(0); // любой тип, включая примитивы
count.value++; // в script — через .value

const form = reactive({ email: '', password: '' }); // только объекты
form.email = 'a@b.c'; // без .value
```

|                       | `ref`                                       | `reactive`                               |
| --------------------- | ------------------------------------------- | ---------------------------------------- |
| Типы                  | любые, включая примитивы                    | только объекты, массивы, `Map`/`Set`     |
| Доступ в `script`     | `.value`                                    | напрямую                                 |
| Доступ в шаблоне      | автоматически разворачивается, без `.value` | напрямую                                 |
| Переприсвоить целиком | `items.value = newArray` — работает         | `state = reactive({...})` — ломает связь |
| Деструктуризация      | не нужна                                    | **теряет реактивность**                  |

`ref` с объектом внутри делает `reactive` над этим объектом. Официальная рекомендация — `ref` по умолчанию: единообразно и без сюрпризов при переприсваивании. В панели MiniCloud во views везде `ref` (`error`, `busy`, `plans`), а `reactive` — на форме регистрации в `apps/site/pages/register.vue`.

**Зачем `.value`**: примитив нельзя обернуть в Proxy, поэтому `ref` — объект-обёртка с геттером/сеттером `value`, через который идёт `track`/`trigger`.

### Потеря реактивности и toRefs

```ts
const state = reactive({ page: 1, total: 0 });

const { page } = state; // page — просто число 1, связи со state больше нет
state.page = 2; // page всё ещё 1

const { page: pageRef } = toRefs(state); // ref, привязанный к state.page
const totalRef = toRef(state, 'total');
pageRef.value = 3; // state.page === 3
```

Где ещё теряется реактивность:

- передал `state.page` (примитив) в функцию — функция получила число, а не ссылку;
- деструктурировал Pinia-стор — нужен `storeToRefs`;
- деструктурировал `props` в Vue до 3.5 (в 3.5 деструктуризация `defineProps` реактивна — компилятор переписывает обращения на `props.x`);
- переприсвоил переменную с `reactive`-объектом.

### shallowRef и другие

- `shallowRef` — реактивна только замена `.value`, внутренности не оборачиваются. Для больших неизменяемых данных (тысячи строк с сервера, которые ты заменяешь целиком) и для внешних объектов (экземпляры карт, редакторов).
- `shallowReactive` — реактивен только первый уровень.
- `markRaw(obj)` — никогда не делать реактивным.
- `readonly(obj)` — реактивная read-only обёртка.
- `toRaw(proxy)` — получить исходный объект.

```ts
const rows = shallowRef<Row[]>([]);
rows.value = await api.load(); // триггерит
rows.value.push(row); // НЕ триггерит
triggerRef(rows); // вручную
```

В [stores/servers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/servers.ts) `EventSource` специально хранится **вне** state, в переменной модуля: это браузерный дескриптор, а не данные для рендера, и оборачивать его в Proxy незачем.

## computed vs watch vs watchEffect

```ts
const nameValid = computed(() => NAME_RULE.test(name.value));

watch(
  () => servers.lastEvent,
  (event) => {
    if (event?.serverId === props.id) void load();
  },
);

watchEffect(() => {
  document.title = `${unread.value} новых`; // зависимости собираются автоматически
});
```

|                 | `computed`                                              | `watch`                                                | `watchEffect`                                     |
| --------------- | ------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------- |
| Назначение      | **производное значение**                                | **побочный эффект** на изменение конкретного источника | побочный эффект, зависимости — всё, что прочитано |
| Возвращает      | read-only ref                                           | функцию остановки                                      | функцию остановки                                 |
| Кэш             | да: пересчёт только при изменении зависимостей, ленивый | нет                                                    | нет                                               |
| Старое значение | нет                                                     | `(newVal, oldVal)`                                     | нет                                               |
| Первый запуск   | при первом чтении                                       | только при изменении (или `immediate: true`)           | сразу                                             |
| Асинхронность   | нельзя (должен быть чистым)                             | можно                                                  | можно                                             |

Опции `watch`: `immediate` (запустить сразу), `deep` (следить за вложенными изменениями), `once` (Vue 3.4+), `flush: 'post'` (после обновления DOM). Cleanup — через `onCleanup` в колбэке или `onWatcherCleanup` (3.5).

::: warning Подводный камень
`watch(state.page, ...)` не сработает: ты передал число, а не источник. Источник — это ref, reactive-объект, геттер `() => state.page` или массив источников. И не используй `watch` там, где хватит `computed`: «вычислить из одного другое» — всегда `computed`.
:::

`computed` vs метод: метод в шаблоне вызывается на **каждом** рендере, `computed` возвращает закэшированное значение, пока зависимости не изменились.

## Options API vs Composition API

```vue
<!-- Options API -->
<script lang="ts">
export default defineComponent({
  props: { status: String },
  data: () => ({ count: 0 }),
  computed: {
    double() {
      return this.count * 2;
    },
  },
  watch: {
    count(v) {
      console.log(v);
    },
  },
  methods: {
    inc() {
      this.count++;
    },
  },
  mounted() {
    this.inc();
  },
});
</script>
```

```vue
<!-- Composition API + script setup -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
const props = defineProps<{ status: string }>();
const count = ref(0);
const double = computed(() => count.value * 2);
watch(count, (v) => console.log(v));
const inc = () => count.value++;
onMounted(inc);
</script>
```

| Options API                                                     | Composition API                                |
| --------------------------------------------------------------- | ---------------------------------------------- |
| код разбит по типу опции (data, methods, computed)              | код сгруппирован по **фиче**                   |
| переиспользование — миксины (конфликты имён, неявные источники) | переиспользование — композиблы (явные импорты) |
| `this`, слабее типизация                                        | обычные переменные, отличный вывод типов TS    |
| проще новичкам                                                  | гибче на больших компонентах                   |

`<script setup>` — компилируемый сахар над Composition API: всё объявленное на верхнем уровне сразу доступно в шаблоне, меньше кода, лучше производительность (шаблон компилируется в функцию в той же области видимости). Весь код панели MiniCloud — `<script setup lang="ts">`.

## Single File Components (SFC)

`.vue`-файл: `template` + `script` + `style`. Компилируется `@vitejs/plugin-vue` (`@vue/compiler-sfc`): шаблон → render-функция, scoped-стили → селекторы с `data-v-*`.

```vue
<script setup lang="ts">
import type { ServerStatus } from '@minicloud/api-client';
import { useI18n } from 'vue-i18n';

defineProps<{ status: ServerStatus }>();
const { t } = useI18n();
</script>

<template>
  <span
    class="status-badge"
    :class="`status-badge--${status}`"
    :style="{ '--badge-color': `var(--mc-status-${status})` }"
  >
    {{ t(`status.${status}`) }}
  </span>
</template>

<style scoped lang="scss">
.status-badge {
  color: var(--badge-color);
}
</style>
```

Это реальный [StatusBadge.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/components/StatusBadge.vue): prop с типом из общих контрактов, перевод статуса, БЭМ-модификатор и CSS-переменная, указывающая на токен из `ui-tokens`.

Компилятор шаблонов делает оптимизации, которые недоступны JSX: **статический подъём** (hoisting) неизменяемых узлов, **patch flags** (помечает, что именно в узле динамическое — текст, класс, props), **block tree** (при обновлении обходит только динамические узлы, а не всё дерево).

## Шаблонный синтаксис и директивы

```vue
<template>
  <p v-if="error" class="alert alert--error">{{ error }}</p>
  <p v-else-if="servers.loading && !servers.items.length">{{ t('common.loading') }}</p>
  <table v-else class="card table">
    ...
  </table>

  <tr v-for="server in servers.items" :key="server.id">
    <td>
      <RouterLink :to="{ name: 'server', params: { id: server.id } }">{{ server.name }}</RouterLink>
    </td>
    <td><StatusBadge :status="server.status" /></td>
  </tr>

  <button :disabled="!canTransition(server.status, 'stopping')" @click="run('stop', server)">
    {{ t('actions.stop') }}
  </button>

  <form @submit.prevent="submit">
    <input v-model.trim="name" :class="{ 'field__input--invalid': name && !nameValid }" />
  </form>
</template>
```

| Директива                              | Что делает                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| интерполяция (двойные фигурные скобки) | вывод выражения как текста, экранируется                                       |
| `v-bind:x` / `:x`                      | привязать атрибут/prop; `v-bind="obj"` — все поля                              |
| `v-on:click` / `@click`                | обработчик; модификаторы `.prevent`, `.stop`, `.once`, `.self`, `@keyup.enter` |
| `v-model`                              | двусторонняя привязка; модификаторы `.trim`, `.number`, `.lazy`                |
| `v-if` / `v-else-if` / `v-else`        | условный рендер                                                                |
| `v-show`                               | переключает `display: none`                                                    |
| `v-for`                                | список, обязательно с `:key`                                                   |
| `v-html`                               | вставить HTML — **риск XSS**                                                   |
| `v-slot` / `#name`                     | слоты                                                                          |
| `v-once`, `v-memo`                     | отрендерить один раз / мемоизировать поддерево                                 |

### v-if vs v-show

| `v-if`                                                       | `v-show`                                     |
| ------------------------------------------------------------ | -------------------------------------------- |
| элемента нет в DOM, компонент размонтирован (state теряется) | элемент всегда в DOM, только `display: none` |
| дороже переключать                                           | дороже начальный рендер                      |
| для редко меняющихся условий, тяжёлых компонентов            | для частых переключений (табы, дропдауны)    |
| работает с `template`                                        | не работает с `template`                     |

::: warning Подводный камень
`v-if` и `v-for` на одном элементе: во Vue 3 у `v-if` **больший** приоритет (во Vue 2 — наоборот), поэтому в нём не видна переменная цикла. Фильтруй через `computed` или оберни в `template v-for`.
:::

Ключ в `v-for` нужен по той же причине, что и в React: сопоставление элементов при изменении списка. Индекс в качестве ключа ломает state строк при вставке/сортировке.

## Props и emits

```vue
<script setup lang="ts">
const props = withDefaults(defineProps<{ page: number; limit?: number; total: number }>(), {
  limit: 20,
});

const emit = defineEmits<{
  page: [value: number];
  close: [];
}>();

function next() {
  emit('page', props.page + 1);
}
</script>
```

Vue 3.5 позволяет деструктуризацию с дефолтами: `const { limit = 20 } = defineProps<...>()` — и она остаётся реактивной. Props — только для чтения, как в React. Родитель слушает событие: `@page="load"`.

`defineProps`/`defineEmits` — **макросы компилятора**: их не надо импортировать, они существуют только в `<script setup>`. В [ServerView.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/views/ServerView.vue) `defineProps<{ id: string }>()` получает id прямо из маршрута благодаря `props: true` в роутере.

### v-model на компонентах и defineModel

`v-model` на компоненте — это prop `modelValue` + событие `update:modelValue`. С Vue 3.4 есть макрос `defineModel`:

```vue
<!-- SearchInput.vue -->
<script setup lang="ts">
const query = defineModel<string>({ required: true });
const status = defineModel<string>('status');
</script>

<template>
  <input v-model="query" />
  <select v-model="status">
    ...
  </select>
</template>
```

```vue
<SearchInput v-model="q" v-model:status="statusFilter" />
```

До `defineModel` то же писали вручную: `props.modelValue` + `emit('update:modelValue', v)` или `computed` с `get`/`set`.

## Слоты

Слот (slot) — место, куда родитель передаёт разметку. Аналог `children` и render props в React.

```vue
<!-- Card.vue -->
<template>
  <section class="card">
    <header><slot name="title">Без названия</slot></header>
    <slot />
    <footer v-if="$slots.footer"><slot name="footer" /></footer>
  </section>
</template>
```

```vue
<Card>
  <template #title>Мои серверы</template>
  <p>Основной контент в default-слот</p>
  <template #footer><button>Ещё</button></template>
</Card>
```

**Scoped slot** — дочерний компонент передаёт данные обратно в слот родителя:

```vue
<!-- DataTable.vue -->
<template>
  <tr v-for="row in rows" :key="row.id">
    <slot name="row" :row="row" :index="row.id" />
  </tr>
</template>
```

```vue
<DataTable :rows="servers">
  <template #row="{ row }">
    <td>{{ row.name }}</td>
    <td><StatusBadge :status="row.status" /></td>
  </template>
</DataTable>
```

Логика (пагинация, сортировка) — в таблице, внешний вид ячеек — у вызывающего.

## provide / inject

Передача зависимостей вглубь без prop drilling. Аналог React Context, но **без лишних ре-рендеров**: передаётся сам реактивный объект, и обновятся только те компоненты, которые прочитали изменившееся поле.

```ts
// types
import type { InjectionKey, Ref } from 'vue';
export const ThemeKey: InjectionKey<Ref<'light' | 'dark'>> = Symbol('theme');

// предок
const theme = ref<'light' | 'dark'>('light');
provide(ThemeKey, readonly(theme));

// потомок
const theme = inject(ThemeKey); // Ref | undefined, тип выводится из ключа
const themeOrDefault = inject(ThemeKey, ref('light'));
```

`InjectionKey` с `Symbol` даёт типизацию и исключает коллизии строковых ключей. Плагины (`app.use(router)`, Pinia, vue-i18n) работают именно через `app.provide`, а `useRouter()`/`useI18n()` — это `inject` внутри.

## Жизненный цикл

```mermaid
flowchart LR
  S["setup()"] --> BM[onBeforeMount] --> M[onMounted]
  M --> BU[onBeforeUpdate] --> U[onUpdated] --> BU
  M --> BUM[onBeforeUnmount] --> UM[onUnmounted]
```

| Хук                               | Когда                         | Для чего                                      |
| --------------------------------- | ----------------------------- | --------------------------------------------- |
| `setup` / тело `script setup`     | до монтирования               | state, computed, watch                        |
| `onMounted`                       | DOM вставлен                  | загрузка данных в SPA, доступ к DOM, подписки |
| `onUpdated`                       | после ре-рендера              | редко; замеры DOM                             |
| `onBeforeUnmount` / `onUnmounted` | перед/после удаления          | отписки, таймеры, `close()`                   |
| `onActivated` / `onDeactivated`   | для компонентов в `KeepAlive` | приостановить/возобновить                     |
| `onErrorCaptured`                 | ошибка у потомка              | аналог error boundary                         |
| `onServerPrefetch`                | SSR                           | загрузка данных на сервере                    |

В панели данные грузятся в `onMounted`: `onMounted(() => load(1))` в ServersView, загрузка тарифов в OrderView. При SSR `onMounted` на сервере **не вызывается** — поэтому в Nuxt данные грузят через `useAsyncData` (см. [Nuxt](/frontend/nuxt)).

## Композиблы (composables)

Композибл — функция `use*`, которая использует Composition API и инкапсулирует логику с состоянием. Аналог кастомных хуков React, но вызывается **один раз** в `setup`, а не на каждый рендер, поэтому нет правил порядка и нет проблемы устаревших замыканий.

```ts
export function useEventSource<T>(url: Ref<string | null>) {
  const last = shallowRef<T | null>(null);
  const status = ref<'idle' | 'open' | 'closed'>('idle');
  let es: EventSource | null = null;

  watch(
    url,
    (value) => {
      es?.close();
      if (!value) return;
      es = new EventSource(value);
      es.onopen = () => (status.value = 'open');
      es.onmessage = (e) => (last.value = JSON.parse(e.data) as T);
    },
    { immediate: true },
  );

  onBeforeUnmount(() => es?.close());
  return { last, status };
}
```

Соглашения: имя с `use`, возвращать объект из ref'ов (чтобы деструктуризация не ломала реактивность), принимать ref или геттер (`MaybeRefOrGetter` + `toValue()`). Готовая коллекция — VueUse (`useDebounceFn`, `useLocalStorage`, `useEventSource`). В Nuxt-сайте MiniCloud есть композибл [useApi.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/site/composables/useApi.ts).

## nextTick и асинхронное обновление DOM

Изменения state не применяются к DOM синхронно. Vue собирает их и обновляет DOM **один раз** в микрозадаче (буферизация, как батчинг в React). Если нужно прочитать обновлённый DOM сразу после изменения — `nextTick`.

```ts
const editing = ref(false);
const input = useTemplateRef<HTMLInputElement>('nameInput'); // Vue 3.5

async function startEdit() {
  editing.value = true;
  // здесь input ещё не отрендерен
  await nextTick();
  input.value?.focus();
}
```

## Teleport, KeepAlive, Suspense

```vue
<!-- Teleport: отрендерить в другой узел DOM (аналог портала в React) -->
<Teleport to="body">
  <div v-if="open" class="modal">...</div>
</Teleport>

<!-- KeepAlive: не уничтожать компонент при переключении, а кэшировать -->
<RouterView v-slot="{ Component }">
  <KeepAlive :include="['ServersView']" :max="5">
    <component :is="Component" />
  </KeepAlive>
</RouterView>

<!-- Suspense: ждать async setup у потомков (экспериментальный) -->
<Suspense>
  <AsyncDashboard />
  <template #fallback>Загрузка…</template>
</Suspense>
```

- **Teleport** — модалки и тосты вне stacking context родителя.
- **KeepAlive** — сохранить state вкладок/списка при уходе со страницы (скролл, фильтры). Срабатывают `onActivated`/`onDeactivated`.
- **Suspense** — для компонентов с `await` на верхнем уровне `script setup`. В Nuxt используется под капотом для страниц.

В панели MiniCloud ни одного из них нет: модалок нет (удаление подтверждается `window.confirm`), а список серверов живёт в Pinia, поэтому его не надо держать в `KeepAlive`.

## Pinia

Pinia — официальный стор Vue (замена Vuex): без мутаций, с типизацией из коробки, модульные сторы вместо одного дерева, devtools, SSR-поддержка.

### Options vs setup stores

```ts
// Options store — как в MiniCloud
export const useServersStore = defineStore('servers', {
  state: () => ({ items: [] as Server[], page: 1, limit: 10, total: 0, loading: false }),
  getters: {
    pageCount: (state) => Math.max(1, Math.ceil(state.total / state.limit)),
  },
  actions: {
    async load(page?: number) {
      this.loading = true;
      try {
        const result = await api.servers.list({ page: page ?? this.page, limit: this.limit });
        this.items = result.items;
        this.page = result.page;
        this.total = result.total;
      } finally {
        this.loading = false;
      }
    },
  },
});

// Setup store — то же самое на Composition API
export const useServersStore = defineStore('servers', () => {
  const items = ref<Server[]>([]);
  const total = ref(0);
  const limit = ref(10);
  const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit.value)));
  async function load(page = 1) { ... }
  return { items, total, limit, pageCount, load };
});
```

| Options store                                       | Setup store                                                              |
| --------------------------------------------------- | ------------------------------------------------------------------------ |
| `state` / `getters` / `actions` — жёсткая структура | ref = state, computed = getter, function = action                        |
| `$reset()` из коробки                               | `$reset` надо писать самому                                              |
| `this` внутри actions                               | замыкания                                                                |
| легко читать, легко объяснить новичку               | можно использовать `watch`, композиблы, `inject` внутри стора            |
|                                                     | обязательно вернуть **всё** состояние, иначе не попадёт в devtools и SSR |

**Почему в MiniCloud options-стиль**: проект учебный, а явное разделение на state / getters / actions делает стор самодокументируемым — сразу видно, что данные, что производное, что команды. Это знакомо и тем, кто пришёл из Vuex. Возможностей setup-стора (композиблы, `watch` внутри стора) панели не нужно: SSE-подписка сделана обычной action `connectStream`, а время её жизни контролирует `App.vue` через `watch` на `isAuthenticated`.

### storeToRefs

```ts
const servers = useServersStore();

const { items, loading } = servers; // НЕ реактивно: стор — reactive-объект
const { items, loading, pageCount } = storeToRefs(servers); // ref'ы на state и getters
const { load, order } = servers; // actions можно деструктурировать напрямую
```

В панели деструктуризации нет вообще — views пишут `servers.items`, `servers.loading`, и это тоже правильный способ.

### Стор с SSE: реальный код

```ts
// apps/panel/src/stores/servers.ts
let stream: EventSource | null = null;

connectStream(): void {
  const auth = useAuthStore();
  if (stream || !auth.accessToken) return;
  // EventSource не умеет отправлять Authorization, поэтому токен в URL
  stream = new EventSource(api.servers.streamUrl(auth.accessToken));
  stream.onmessage = (message: MessageEvent<string>) => {
    this.applyStatusEvent(JSON.parse(message.data) as ServerStatusEvent);
  };
  stream.onerror = () => {
    // CONNECTING — браузер переподключится сам; CLOSED — истёк токен
    if (stream?.readyState !== EventSource.CLOSED) return;
    this.disconnectStream();
    void auth.refresh().then((token) => {
      if (token) this.connectStream();
    });
  };
},

applyStatusEvent(event: ServerStatusEvent): void {
  this.lastEvent = event;
  const item = this.items.find((server) => server.id === event.serverId);
  if (!item) return;
  item.status = event.toStatus;
  item.ip = event.ip;
},
```

Реактивность Proxy позволяет просто мутировать `item.status` — перерисуется только строка и бейдж, которые читают это поле. В React для того же пришлось бы заменить массив и объект. А `ServerView` следит через `watch` за `servers.lastEvent` и перезагружает историю своего сервера.

Тестировать стор просто — `setActivePinia(createPinia())` в `beforeEach` ([servers.test.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/servers.test.ts)).

## Vue Router

```ts
// apps/panel/src/router.ts
export const router = createRouter({
  history: createWebHistory(), // /servers/42 без #; nginx отдаёт index.html на любой путь
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('./views/LoginView.vue'),
      meta: { public: true },
    },
    { path: '/', name: 'servers', component: ServersView },
    { path: '/order', name: 'order', component: () => import('./views/OrderView.vue') },
    {
      path: '/servers/:id',
      name: 'server',
      component: () => import('./views/ServerView.vue'),
      props: true,
    },
  ],
});

router.beforeEach((to) => {
  const auth = useAuthStore();
  if (!to.meta.public && !auth.isAuthenticated) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }
  if (to.name === 'login' && auth.isAuthenticated) return { name: 'servers' };
  return true;
});
```

- **Guards (навигационные хуки)**: глобальные `beforeEach`, `beforeResolve`, `afterEach`; на маршруте `beforeEnter`; в компоненте `onBeforeRouteLeave` («есть несохранённые изменения»), `onBeforeRouteUpdate`. Возвращают `true`, `false` (отмена) или маршрут для редиректа.
- **`meta`** с типизацией через `declare module 'vue-router'` ([env.d.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/env.d.ts) объявляет `public?: boolean`).
- **`props: true`** — параметры маршрута приходят как props, компонент не зависит от роутера и легко тестируется.
- **Ленивая загрузка**: `() => import(...)` — отдельный чанк.
- History-режимы: `createWebHistory` (нужна настройка сервера — `try_files ... /index.html`), `createWebHashHistory` (`/#/servers`, без настройки сервера), `createMemoryHistory` (SSR, тесты).

Guard проверяет только **наличие** токена — валиден ли он, решает api (401 → refresh). Порядок в `main.ts` важен: Pinia подключается раньше роутера, потому что первая навигация уже вызывает guard, а он использует стор.

## vue-i18n

```ts
// apps/panel/src/i18n.ts
export function createAppI18n(locale: Locale = savedLocale()) {
  return createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { en, ru } });
}
```

```vue
<script setup lang="ts">
const { t, locale } = useI18n();
const formatDate = (iso: string) => new Date(iso).toLocaleString(locale.value);
</script>

<template>
  <span>{{ t('servers.page', { page: servers.page, pages: servers.pageCount }) }}</span>
</template>
```

- `legacy: false` — режим Composition API (`useI18n()`), а не глобальный `$t` из Options API.
- Интерполяция параметров, плюрализация (`t('servers.count', n)`), `fallbackLocale`.
- Типобезопасность ключей: в MiniCloud `ru.ts` объявлен как `const ru: typeof en`, поэтому забытый ключ — ошибка компиляции.
- Выбор языка сохраняется в `localStorage` (`savedLocale`/`saveLocale`), переключатель в `App.vue` меняет `locale.value` — весь интерфейс перерисуется реактивно.
- Даты и числа — через `Intl` (`toLocaleString(locale.value)`) или `d()`/`n()` из vue-i18n.

## Vue vs React

|                       | Vue 3                                                                                             | React                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Реактивность          | **push**: Proxy отслеживает зависимости, обновляется только то, что прочитало изменившиеся данные | **pull**: `setState` → повторный вызов компонента и его поддерева, сравнение VDOM       |
| Мутации               | можно мутировать (`item.status = 'running'`)                                                      | только иммутабельные обновления                                                         |
| Шаблоны               | HTML-шаблоны с директивами, компилятор оптимизирует (patch flags, hoisting)                       | JSX — просто JavaScript, полная гибкость                                                |
| Ре-рендеры            | точечные, мемоизация почти не нужна                                                               | каскадом вниз; `memo`, `useMemo`, `useCallback` или React Compiler                      |
| Логика с состоянием   | композиблы, `setup` вызывается один раз                                                           | хуки, функция вызывается на каждый рендер, правила хуков, stale closures                |
| Двусторонняя привязка | `v-model`                                                                                         | вручную `value` + `onChange`                                                            |
| Стили                 | scoped из коробки в SFC                                                                           | на выбор: CSS Modules, CSS-in-JS, Tailwind                                              |
| Экосистема            | официальные Router, Pinia, Nuxt, Vite (тот же автор) — согласованный стек                         | огромная, но выбор за тобой: React Router/TanStack Router, Redux/Zustand, Next.js/Remix |
| SSR-фреймворк         | Nuxt                                                                                              | Next.js, React Router v7                                                                |
| Порог входа           | ниже                                                                                              | выше, но больше вакансий                                                                |
| Server Components     | нет (есть Nuxt server components, islands)                                                        | есть                                                                                    |

::: tip Как сказать на собесе
«Главная разница — модель реактивности. Vue знает, какой компонент от каких данных зависит, и обновляет точечно. React перезапускает компонент целиком и сравнивает результат, поэтому там есть правила хуков и ручная мемоизация. В MiniCloud это хорошо видно: в панели SSE-событие просто мутирует `item.status` в Pinia, а в support серверные данные живут в иммутабельном кэше TanStack Query и обновляются инвалидацией».
:::

## В MiniCloud

- [apps/panel/src/stores/servers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/servers.ts) — options-стор: список с пагинацией, getter `pageCount`, команды start/stop/remove, `upsert`, SSE-поток с переподключением после refresh токена, `EventSource` вне реактивного state.
- [apps/panel/src/stores/auth.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/auth.ts) — токены в state и `localStorage`, getter `isAuthenticated`, общий промис `refreshing`, чтобы пять одновременных 401 сделали один refresh.
- [apps/panel/src/App.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/App.vue) — `watch(() => auth.isAuthenticated, ..., { immediate: true })` открывает и закрывает SSE; переключатель языка.
- [apps/panel/src/views/OrderView.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/views/OrderView.vue) — `ref` + `computed` для валидации имени, `v-model.trim`, `v-for` по тарифам с `:key`, загрузка в `onMounted`, ключ идемпотентности на попытку заказа.
- [apps/panel/src/views/ServerView.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/views/ServerView.vue) — `defineProps` из маршрута, `watch` на `lastEvent` стора, `Promise.all` для сервера и истории.
- [apps/panel/src/router.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/router.ts) — guard `beforeEach` с `redirect`, ленивые маршруты, типизированный `meta`.
- [apps/panel/src/components/StatusBadge.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/components/StatusBadge.vue) и [StatusBadge.test.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/components/StatusBadge.test.ts) — SFC и тест через `@vue/test-utils` с подключённым i18n-плагином.

Что бы улучшил: вынести SSE в композибл `useServerStream` (сейчас он в сторе — тоже ок), `onBeforeRouteLeave` на форме заказа, модалку подтверждения удаления через `Teleport` вместо `window.confirm`, `shallowRef` для истории событий.

## Вопросы на собеседовании

::: details Как устроена реактивность во Vue 3?
Через `Proxy`: при чтении свойства внутри активного эффекта (рендер, computed, watch) вызывается `track` и эффект записывается в подписчики этого свойства; при записи — `trigger`, и подписчики ставятся в очередь. Обновление DOM батчится в микрозадаче. Во Vue 2 был `Object.defineProperty`, который не видел новые свойства и индексы массивов.
:::

::: details ref или reactive — что выбрать?
`ref` работает с любыми типами, его можно переприсвоить целиком и безопасно передавать и возвращать из функций; минус — `.value` в скрипте. `reactive` — только объекты, без `.value`, но ломается при деструктуризации и переприсвоении. Официальная рекомендация — `ref` по умолчанию.
:::

::: details Почему пропадает реактивность при деструктуризации?
Реактивность живёт в Proxy-объекте. Деструктуризация копирует текущие примитивные значения в обычные переменные — связи с Proxy больше нет. Решения: `toRefs`/`toRef` для reactive, `storeToRefs` для Pinia, обращение через `props.x` (или деструктуризация `defineProps` в Vue 3.5, которую компилятор переписывает).
:::

::: details computed vs watch?
`computed` — для производных значений: чистый, ленивый и кэшируется до изменения зависимостей. `watch` — для побочных эффектов при изменении конкретного источника: запрос, запись в localStorage, вызов API; даёт старое и новое значение, может быть асинхронным. Если можно выразить через `computed` — используй `computed`.
:::

::: details watch vs watchEffect?
`watch` следит за явно указанными источниками, по умолчанию не запускается сразу и даёт старое значение. `watchEffect` запускается сразу и сам собирает зависимости из всего, что прочитал. `watchEffect` удобнее для простого кода, `watch` — точнее и предсказуемее, когда важно, на что именно реагировать.
:::

::: details Options API vs Composition API?
Options API раскладывает код по типам (data, methods, computed), и одна фича размазана по компоненту; переиспользование через миксины с конфликтами имён. Composition API группирует код по фичам, переиспользование через композиблы с явными импортами, отличная типизация. `<script setup>` — компилируемый сахар, который убирает шаблонный код.
:::

::: details v-if или v-show?
`v-if` действительно добавляет и удаляет элемент (компонент размонтируется, state теряется) — дешевле начальный рендер, дороже переключение. `v-show` всегда рендерит и переключает `display: none` — для частых переключений. У `v-if` и `v-for` на одном элементе во Vue 3 приоритет у `v-if`.
:::

::: details Как работает v-model на компоненте?
Это сахар: prop `modelValue` + событие `update:modelValue`. С аргументом — `v-model:title` даёт prop `title` и `update:title`, так можно иметь несколько моделей. С Vue 3.4 макрос `defineModel()` возвращает ref, который сам эмитит обновление. Модификаторы (`.trim`, `.number`) тоже можно поддержать.
:::

::: details Что такое scoped slots?
Слот, в который дочерний компонент передаёт данные: ребёнок пишет `slot :row="row"`, родитель получает `#row="{ row }"` и решает, как это отрендерить. Позволяет вынести логику (список, пагинация, загрузка) в компонент, а внешний вид оставить вызывающему. Аналог render props в React.
:::

::: details provide/inject vs Context в React?
Оба решают prop drilling. Но в React изменение значения контекста ре-рендерит всех потребителей. Во Vue через `provide` передаётся реактивный объект, и обновятся только компоненты, которые читали изменившееся поле. Для типизации — `InjectionKey` на `Symbol`.
:::

::: details Что такое nextTick и зачем он нужен?
Vue обновляет DOM не сразу, а пачкой в следующей микрозадаче. `nextTick` возвращает промис, который резолвится после этого обновления. Нужен, когда сразу после изменения state надо прочитать или сфокусировать новый DOM-элемент.
:::

::: details Композиблы vs хуки React?
Похожая идея — функция с состоянием, переиспользующая логику. Но `setup` вызывается один раз, поэтому у композиблов нет правил порядка вызова, нет устаревших замыканий и не нужны массивы зависимостей и `useCallback`. Возвращают обычно объект ref'ов, чтобы деструктуризация не ломала реактивность.
:::

::: details Pinia: options store vs setup store?
Options — `state`/`getters`/`actions`, явная структура, `$reset` из коробки, похоже на Vuex. Setup — функция с `ref`/`computed`/функциями, можно использовать `watch` и композиблы внутри, но надо вернуть всё состояние. В MiniCloud выбран options-стиль ради читаемости: сразу видно, что данные, что производное, что команды.
:::

::: details Чем Pinia лучше Vuex?
Нет мутаций — actions меняют state напрямую. Полный вывод типов без обёрток. Модульные сторы вместо одного дерева с namespaced-модулями, они загружаются по требованию и хорошо шейкаются. Меньше бойлерплейта, devtools и SSR поддерживаются. Vuex официально в режиме поддержки.
:::

::: details Как сделать guard для авторизации во Vue Router?
Глобальный `router.beforeEach`: если маршрут не публичный (флаг в `meta`) и пользователь не залогинен — вернуть редирект на login с `query.redirect`. После входа — `router.push(redirect)`. Guard проверяет только наличие сессии на клиенте, настоящая защита — на сервере. Так сделано в `apps/panel/src/router.ts`.
:::

::: details Что такое KeepAlive и когда использовать?
Обёртка, которая не уничтожает компоненты при переключении, а кэширует их с state и DOM. Подходит для вкладок и списков, куда пользователь возвращается: сохранятся скролл, фильтры, введённые данные. Управление через `include`/`exclude`/`max`, хуки `onActivated`/`onDeactivated`.
:::

::: details Чем Vue отличается от React?
Главное — модель реактивности: Vue отслеживает зависимости и обновляет точечно, React перерендеривает поддерево и сравнивает VDOM, поэтому в React нужна мемоизация и правила хуков. Vue — HTML-шаблоны, которые компилятор оптимизирует, React — JSX. Vue разрешает мутации, React требует иммутабельности. Экосистема Vue официальная и согласованная, у React — огромная и на выбор.
:::

## Шпаргалка

- Реактивность: Proxy, `track` на чтении, `trigger` на записи, DOM обновляется пачкой в микрозадаче.
- `ref` — всё, `.value` в скрипте; `reactive` — объекты, ломается при деструктуризации → `toRefs`.
- `shallowRef` — для больших заменяемых данных и внешних объектов; `markRaw` — не оборачивать.
- `computed` — кэш, производное; `watch` — эффект на источник; `watchEffect` — эффект с авто-зависимостями.
- `<script setup>`: `defineProps`, `defineEmits`, `defineModel` — макросы без импорта.
- `v-if` — монтирует/размонтирует; `v-show` — `display: none`; у `v-if` приоритет над `v-for`.
- Слоты: default, named (`#name`), scoped (`#row="{ row }"`).
- `provide/inject` + `InjectionKey`; без лишних ре-рендеров.
- `onMounted` не вызывается при SSR; `nextTick` — дождаться DOM.
- `Teleport` — портал, `KeepAlive` — кэш компонентов, `Suspense` — async setup.
- Pinia: options (MiniCloud) vs setup; `storeToRefs` для деструктуризации.
- Router: `beforeEach` + `meta`, `props: true`, `() => import()`.
- vue-i18n: `legacy: false`, `useI18n()`, `fallbackLocale`.

## Почитать

- [vuejs.org: Guide](https://vuejs.org/guide/introduction.html)
- [vuejs.org: Reactivity in Depth](https://vuejs.org/guide/extras/reactivity-in-depth.html)
- [Pinia](https://pinia.vuejs.org/)
- [Vue Router](https://router.vuejs.org/)
- [vue-i18n](https://vue-i18n.intlify.dev/)
- [VueUse](https://vueuse.org/)
