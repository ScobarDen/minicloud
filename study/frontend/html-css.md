# HTML и CSS

Фреймворки меняются, а вёрстка остаётся. На собеседовании fullstack-разработчику дадут посчитать специфичность, спросят про box model, stacking context, flex vs grid, отцентрировать div пятью способами и чем scoped-стили отличаются от CSS Modules. Плюс семантика и формы — это база доступности и SEO.

## Семантическая разметка

Семантика — теги, которые говорят **что это**, а не как выглядит. Нужна для скринридеров, поисковиков, Reader Mode и тестов (Testing Library ищет по ролям, которые дают теги).

| Тег                                                | Смысл                                         |
| -------------------------------------------------- | --------------------------------------------- |
| `header`, `footer`                                 | шапка/подвал страницы или секции              |
| `nav`                                              | блок навигации                                |
| `main`                                             | основной контент, один на страницу            |
| `article`                                          | самодостаточный кусок (пост, карточка товара) |
| `section`                                          | тематический раздел с заголовком              |
| `aside`                                            | побочное (сайдбар)                            |
| `h1`–`h6`                                          | иерархия заголовков без пропусков уровней     |
| `button` vs `a`                                    | кнопка — действие, ссылка — переход по URL    |
| `dl`/`dt`/`dd`                                     | пары «термин — значение»                      |
| `table`/`thead`/`th`                               | табличные данные (не для вёрстки)             |
| `time`, `figure`/`figcaption`, `fieldset`/`legend` | дата, иллюстрация с подписью, группа полей    |

```html
<main class="page">
  <h1>Мои серверы</h1>
  <table>
    <thead>
      <tr>
        <th scope="col">Имя</th>
        <th scope="col">Статус</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><a href="/servers/42">web-1</a></td>
        <td>running</td>
      </tr>
    </tbody>
  </table>
</main>
```

::: warning Подводный камень
`div` с `onClick` вместо `button` — частая ошибка: не фокусируется с клавиатуры, не нажимается Enter, скринридер не скажет «кнопка». И наоборот: `button` внутри `form` по умолчанию имеет `type="submit"` — ставь `type="button"` у кнопок, которые не отправляют форму.
:::

## Формы и нативная валидация

Браузер умеет валидировать сам, без JS: `required`, `type="email"`, `minlength`, `maxlength`, `min`, `max`, `step`, `pattern`. Невалидное поле получает псевдокласс `:invalid`, форма не отправится и покажет подсказку.

```html
<form>
  <label>
    Имя сервера
    <input name="name" required pattern="[a-z0-9][a-z0-9-]{2,31}" autocomplete="off" />
  </label>
  <label>
    E-mail
    <input type="email" name="email" autocomplete="username" required />
  </label>
  <button type="submit">Заказать</button>
</form>
```

```ts
const input = form.elements.namedItem('name') as HTMLInputElement;
input.validity.patternMismatch; // true/false
input.setCustomValidity('Имя уже занято'); // своя ошибка, '' — сбросить
form.checkValidity();
form.reportValidity(); // проверить и показать подсказки
```

Полезное:

- `:user-invalid` — как `:invalid`, но только после взаимодействия пользователя (не краснеет пустая форма при загрузке).
- `novalidate` на `form` — выключить нативную валидацию, когда валидирует JS (zod, react-hook-form) и нужен единый стиль ошибок.
- `autocomplete` (`username`, `current-password`, `new-password`, `email`) — менеджеры паролей и автозаполнение.
- `inputmode="numeric"` — цифровая клавиатура на мобильных.

::: tip
Клиентская валидация — для UX, серверная — для безопасности. Браузеру доверять нельзя: в MiniCloud правило имени сервера продублировано в `OrderView` и в `CreateServerDto` в api.
:::

## Box model и box-sizing

Каждый элемент — прямоугольник из четырёх слоёв: content → padding → border → margin.

```css
.card {
  width: 300px;
  padding: 16px;
  border: 1px solid #ddd;
}
/* content-box (по умолчанию): итоговая ширина = 300 + 16*2 + 1*2 = 334px */
/* border-box: итоговая ширина = 300px, контент сожмётся до 266px */

*,
*::before,
*::after {
  box-sizing: border-box;
}
```

`border-box` почти везде включают глобально: «ширина — это то, что я написал».

**Схлопывание отступов (margin collapsing)**: вертикальные `margin` соседних блоков не складываются, берётся больший. Также margin ребёнка может «выпасть» за родителя. Не схлопываются: во flex/grid-контейнерах, при `padding`/`border` у родителя, при `display: flow-root`.

## display

| Значение               | Поведение                                                                   |
| ---------------------- | --------------------------------------------------------------------------- |
| `block`                | с новой строки, на всю ширину, принимает `width`/`height`                   |
| `inline`               | в потоке текста, `width`/`height` и вертикальные `margin` игнорируются      |
| `inline-block`         | в строке, но размеры работают                                               |
| `none`                 | нет в render tree, не занимает места                                        |
| `flex` / `inline-flex` | flex-контейнер                                                              |
| `grid` / `inline-grid` | grid-контейнер                                                              |
| `contents`             | сам бокс исчезает, дети встают в родителя                                   |
| `flow-root`            | новый блочный контекст форматирования (BFC), лечит выпадение float и margin |

`visibility: hidden` — места занимает, не видно. `opacity: 0` — места занимает, кликается. `display: none` — ничего.

## Позиционирование

| `position` | Относительно чего                                                                        | В потоке?          |
| ---------- | ---------------------------------------------------------------------------------------- | ------------------ |
| `static`   | по умолчанию, `top/left` не работают                                                     | да                 |
| `relative` | своего обычного места                                                                    | да, место остаётся |
| `absolute` | ближайшего **позиционированного** предка (не `static`)                                   | нет                |
| `fixed`    | вьюпорта (если у предка нет `transform`/`filter`)                                        | нет                |
| `sticky`   | ведёт себя как relative, пока не доскроллили до порога, потом липнет в пределах родителя | да                 |

```css
.table thead th {
  position: sticky;
  top: 0;
  background: var(--mc-color-surface);
}
```

::: warning Подводный камень
`sticky` не работает, если у какого-то предка `overflow: hidden/auto` (он становится скролл-контейнером) или у родителя нет места для «прилипания». `fixed` внутри предка с `transform` позиционируется относительно этого предка, а не окна.
:::

### Stacking context и z-index

`z-index` работает только у позиционированных элементов (и у flex/grid-детей). Сравниваются значения **внутри одного контекста наложения** (stacking context). Новый контекст создают:

- `position` не `static` + `z-index` не `auto`;
- `position: fixed` / `sticky`;
- `opacity` меньше 1, `transform`, `filter`, `will-change`, `isolation: isolate`;
- flex/grid-ребёнок с `z-index`.

```html
<div style="position: relative; z-index: 1">
  <div class="modal" style="position: fixed; z-index: 9999">Модалка</div>
</div>
<div style="position: relative; z-index: 2">Шапка</div>
```

Модалка с `z-index: 9999` окажется **под** шапкой: её контекст — родитель с `z-index: 1`, а он ниже соседа с `2`. Поэтому модалки выносят в конец `body` порталом (`createPortal` в React, `Teleport` во Vue).

## Flexbox

Одномерная раскладка: по главной оси (main axis) и поперечной (cross axis).

```css
.toolbar {
  display: flex;
  flex-direction: row; /* row | column | row-reverse */
  flex-wrap: wrap;
  justify-content: space-between; /* по главной оси */
  align-items: center; /* по поперечной */
  gap: 8px;
}
.toolbar__search {
  flex: 1 1 200px; /* grow shrink basis */
}
.toolbar__spacer {
  flex: 1; /* = 1 1 0%: забирает всё свободное место */
}
```

| Свойство                                   | Где       | Что                                                                                                   |
| ------------------------------------------ | --------- | ----------------------------------------------------------------------------------------------------- |
| `flex-direction`                           | контейнер | направление главной оси                                                                               |
| `justify-content`                          | контейнер | распределение по главной оси: `flex-start`, `center`, `space-between`, `space-around`, `space-evenly` |
| `align-items`                              | контейнер | выравнивание по поперечной: `stretch` (по умолчанию), `center`, `flex-start`, `baseline`              |
| `flex-wrap`                                | контейнер | перенос строк                                                                                         |
| `gap`                                      | контейнер | отступы между элементами                                                                              |
| `flex-grow` / `flex-shrink` / `flex-basis` | ребёнок   | доля свободного места / сжатия / базовый размер                                                       |
| `align-self`, `order`                      | ребёнок   | своё выравнивание, порядок                                                                            |

::: warning Подводный камень
У flex-ребёнка `min-width: auto` по умолчанию — он не сожмётся меньше своего контента, и длинный текст «распирает» строку. Лечится `min-width: 0` (или `overflow: hidden`) на ребёнке.
:::

## Grid

Двумерная раскладка: строки и колонки одновременно.

```css
.plans {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 24px;
}

.details {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 8px 24px;
}

.layout {
  display: grid;
  grid-template-areas:
    'header header'
    'sidebar main';
  grid-template-columns: 240px 1fr;
}
.layout__header {
  grid-area: header;
}
```

- `fr` — доля свободного места.
- `repeat(auto-fit, minmax(240px, 1fr))` — адаптивная сетка без media queries: столько колонок по 240px+, сколько влезет. `auto-fill` оставляет пустые колонки, `auto-fit` растягивает существующие.
- `grid-column: 1 / -1` — растянуть на всю ширину.
- `subgrid` — дети вложенной сетки выравниваются по сетке родителя.

### Когда flex, а когда grid

| Flex                                                 | Grid                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------ |
| одна ось: строка кнопок, навбар, элементы в карточке | две оси: страница, карточки сеткой, форма «лейбл — значение» |
| размер определяется контентом (content-first)        | контент раскладывается по заданной сетке (layout-first)      |
| `justify-content: space-between` для шапки           | `grid-template-areas` для каркаса                            |

Правило: каркас и сетки — grid, выравнивание внутри компонента — flex. Они прекрасно вкладываются друг в друга.

## Специфичность, каскад и наследование

### Подсчёт специфичности

Специфичность (specificity) считается тройкой **(A, B, C)**, сравнение слева направо:

- **A** — id (`#app`);
- **B** — классы, атрибуты, псевдоклассы (`.card`, `[type="text"]`, `:hover`);
- **C** — теги и псевдоэлементы (`div`, `::before`).

| Селектор                 | Специфичность                            |
| ------------------------ | ---------------------------------------- |
| `*`                      | (0,0,0)                                  |
| `li`                     | (0,0,1)                                  |
| `ul li a`                | (0,0,3)                                  |
| `.button`                | (0,1,0)                                  |
| `.button--primary:hover` | (0,2,0)                                  |
| `nav .link.active`       | (0,2,1)                                  |
| `#app .header a`         | (1,1,1)                                  |
| `:where(.card) p`        | (0,0,1) — `:where` всегда 0              |
| `:is(#id, .x) p`         | (1,0,1) — берётся максимум из аргументов |
| `:not(.disabled)`        | (0,1,0) — специфичность аргумента        |

Inline-стиль `style="..."` сильнее любого селектора, `!important` сильнее inline. Один id перебивает любое число классов.

### Каскад

Каскад (cascade) решает конфликт в таком порядке:

1. Происхождение и важность: стили браузера → автора → `!important` автора (упрощённо).
2. **Каскадные слои** `@layer`: более поздний слой побеждает, независимо от специфичности.
3. Специфичность.
4. Порядок в коде: последнее правило побеждает.

```css
@layer reset, base, components;
@layer components {
  .button {
    color: blue;
  }
}
@layer base {
  #app .button {
    color: red;
  } /* проиграет: слой base раньше components */
}
```

### Наследование

Наследуются в основном текстовые свойства: `color`, `font-*`, `line-height`, `visibility`, `cursor`. Не наследуются блочные: `margin`, `padding`, `border`, `background`, `width`. Управление: `inherit`, `initial`, `unset`, `revert`. Пример: `font: inherit` у кнопок и инпутов в MiniCloud — по умолчанию браузер не наследует шрифт в элементы форм.

## Единицы измерения

| Единица               | Относительно чего                                                               | Когда                                                             |
| --------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `px`                  | CSS-пиксель                                                                     | рамки, тени, мелкие детали                                        |
| `rem`                 | `font-size` корня `html` (обычно 16px)                                          | шрифты и отступы — уважают настройку размера шрифта пользователя  |
| `em`                  | `font-size` текущего элемента (для `font-size` — родителя)                      | отступы, которые масштабируются вместе с текстом кнопки           |
| `%`                   | родителя (для `width` — ширины содержащего блока; для `padding` — тоже ширины!) | резиновые размеры                                                 |
| `vw` / `vh`           | 1% ширины/высоты вьюпорта                                                       | полноэкранные блоки                                               |
| `dvh` / `svh` / `lvh` | динамическая / минимальная / максимальная высота вьюпорта                       | мобильные: `100vh` перекрывается адресной строкой, `100dvh` — нет |
| `ch`                  | ширина символа «0»                                                              | ширина поля ввода, длина строки текста                            |
| `cqi` / `cqw`         | размер контейнера (container queries)                                           | компоненты, зависящие от ширины своего контейнера                 |

::: warning Подводный камень
`em` компаундится: `font-size: 1.2em` внутри `1.2em` внутри `1.2em` — это уже 1.728. Для размеров шрифта надёжнее `rem`.
:::

## Адаптивность

**Mobile-first** — базовые стили для узкого экрана, расширения через `min-width`. Проще: на мобильных меньше кода и браузер не перебивает десктопные стили.

```css
.plans {
  display: grid;
  gap: 16px;
}
@media (min-width: 768px) {
  .plans {
    grid-template-columns: repeat(2, 1fr);
  }
}
@media (min-width: 1024px) {
  .plans {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (prefers-reduced-motion: reduce) {
  * {
    animation: none !important;
    transition: none !important;
  }
}
@media (prefers-color-scheme: dark) {
  :root {
    --mc-color-bg: #11141b;
  }
}
```

**Container queries** — компонент адаптируется под **ширину своего контейнера**, а не окна. Одна и та же карточка в узком сайдбаре и в широкой сетке.

```css
.card-slot {
  container-type: inline-size;
  container-name: card;
}
@container card (min-width: 400px) {
  .plan-card {
    flex-direction: row;
  }
}
```

Не забудь `meta name="viewport" content="width=device-width, initial-scale=1"` — без неё мобильный браузер рендерит страницу как десктоп шириной 980px. Она есть во всех трёх фронтах MiniCloud.

## CSS-переменные (custom properties)

```css
:root {
  --mc-color-primary: #2f6bff;
  --mc-space-4: 16px;
}
.button--primary {
  background: var(--mc-color-primary);
  padding: var(--mc-space-2, 8px) var(--mc-space-4); /* второй аргумент — fallback */
}
.theme-dark {
  --mc-color-primary: #6d97ff; /* переопределение для поддерева */
}
```

Отличия от переменных SCSS (`$primary`):

| CSS custom properties                    | SCSS-переменные           |
| ---------------------------------------- | ------------------------- |
| живут в рантайме, наследуются по DOM     | исчезают при компиляции   |
| можно менять из JS и в media queries     | нельзя                    |
| работают в любом фреймворке и без сборки | только при сборке SCSS    |
| темы через переопределение в поддереве   | темы — только пересборкой |

```ts
document.documentElement.style.setProperty('--mc-color-primary', '#ff5a1f');
getComputedStyle(document.documentElement).getPropertyValue('--mc-color-primary');
```

Это и есть **дизайн-токены** (design tokens) — именованные значения цветов, отступов, радиусов, общие для всех продуктов.

## Методология БЭМ

**БЭМ** (BEM: Block, Element, Modifier) — соглашение об именовании классов, чтобы не было конфликтов и специфичность оставалась плоской (один класс).

- **Блок** — самостоятельный компонент: `.card`, `.button`, `.field`.
- **Элемент** — часть блока, `__`: `.field__label`, `.field__input`.
- **Модификатор** — вариант, `--`: `.button--primary`, `.field__input--invalid`.

```scss
.button {
  padding: var(--mc-space-2) var(--mc-space-4);

  &:disabled {
    opacity: 0.5;
  }
  &--primary {
    background: var(--mc-color-primary);
  }
  &--small {
    font-size: var(--mc-font-size-sm);
  }
}
```

```html
<button class="button button--primary button--small">Заказать</button>
```

Правила: не вкладывать элементы в имя (`.card__body__title` — плохо, `.card__title` — хорошо), модификатор всегда рядом с базовым классом, не стилизовать по тегам внутри блока.

## Изоляция стилей: сравнение подходов

| Подход                                                       | Как изолирует                                                        | Плюсы                                                      | Минусы                                              | Где                                            |
| ------------------------------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------- |
| **БЭМ + глобальный CSS**                                     | соглашение об именах                                                 | ноль инструментов, плоская специфичность                   | дисциплина вручную, длинные имена                   | support (`styles.css`), глобальные блоки panel |
| **Scoped styles (Vue)**                                      | компилятор добавляет `data-v-xxxx` к элементам и селекторам          | из коробки в SFC, стили рядом с шаблоном                   | дочерние компоненты не стилизовать без `:deep()`    | panel, site                                    |
| **CSS Modules**                                              | имена классов хешируются при сборке (`.title` → `.Card_title__a1b2`) | настоящая изоляция, работает с любым фреймворком           | `styles.title` в коде, глобальные — через `:global` | частый выбор в React                           |
| **CSS-in-JS** (styled-components, Emotion)                   | генерация классов в рантайме                                         | динамика от props, colocated                               | цена рантайма, проблемы с SSR и Server Components   | старые React-проекты                           |
| **Zero-runtime CSS-in-JS** (vanilla-extract, Linaria, Panda) | генерация CSS при сборке                                             | типизация, нет рантайма                                    | ещё один инструмент сборки                          | новые проекты                                  |
| **Tailwind** (utility-first)                                 | атомарные классы в разметке                                          | скорость, дизайн-система в конфиге, маленький итоговый CSS | «грязная» разметка, порог входа                     | очень популярен в React/Nuxt                   |

```vue
<style scoped lang="scss">
.status-badge {
  color: var(--badge-color);
}
/* компилируется примерно в .status-badge[data-v-7ba5bd90] */
:deep(.child-class) {
  margin: 0;
}
</style>
```

```tsx
import styles from './Card.module.css';
export const Card = () => <div className={styles.card}>...</div>;
```

## Препроцессор SCSS

SCSS (Sass) добавляет к CSS: переменные `$x`, вложенность и `&`, миксины `@mixin`/`@include`, функции, модули `@use`/`@forward`, циклы `@each`. Компилируется в обычный CSS (во Vite достаточно установить пакет `sass`).

```scss
@use 'sass:map';

$breakpoints: (
  md: 768px,
  lg: 1024px,
);

@mixin from($bp) {
  @media (min-width: map.get($breakpoints, $bp)) {
    @content;
  }
}

.page {
  padding: var(--mc-space-4);
  @include from(md) {
    padding: var(--mc-space-6);
  }

  &__title {
    font-size: var(--mc-font-size-lg);
  }
}

@each $status in pending, provisioning, starting {
  .badge--#{$status} {
    animation: pulse 1s infinite alternate;
  }
}
```

Нативный CSS уже умеет переменные, вложенность (CSS Nesting) и `@layer`, так что SCSS всё чаще нужен только ради миксинов и циклов. `@import` в Sass устарел — используй `@use`.

## Центрирование: 5 способов

```css
/* 1. Flex */
.parent {
  display: flex;
  justify-content: center;
  align-items: center;
}

/* 2. Grid — самый короткий */
.parent {
  display: grid;
  place-items: center;
}

/* 3. absolute + transform — когда размер ребёнка неизвестен */
.parent {
  position: relative;
}
.child {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}

/* 4. absolute + inset + margin auto — размер ребёнка известен */
.child {
  position: absolute;
  inset: 0;
  margin: auto;
  width: 200px;
  height: 100px;
}

/* 5. margin auto — только по горизонтали для блока с шириной; во flex-контейнере — по обеим осям */
.child {
  width: 360px;
  margin: 0 auto;
}
.flex-parent > .child {
  margin: auto;
}
```

Бонусы: `text-align: center` для inline-контента, `line-height` равный высоте для одной строки текста. Так центрирована форма входа в панели MiniCloud: `max-width: 360px; margin: ... auto 0`.

## Анимации

| `transition`                                                       | `animation` + `@keyframes`                              |
| ------------------------------------------------------------------ | ------------------------------------------------------- |
| плавный переход **между двумя состояниями** при изменении свойства | многошаговая анимация по ключевым кадрам                |
| нужен триггер (`:hover`, смена класса)                             | запускается сама, может быть бесконечной                |
| нельзя зациклить                                                   | `infinite`, `alternate`, `animation-delay`, `fill-mode` |

```css
.button {
  transition:
    background-color 150ms ease,
    transform 150ms ease;
}
.button:hover {
  transform: translateY(-1px);
}

@keyframes pulse {
  to {
    opacity: 0.3;
  }
}
.dot {
  animation: pulse 1s ease-in-out infinite alternate;
}
```

**Производительность**: анимируй только `transform` и `opacity` — они обрабатываются на этапе composite на GPU без layout и paint. Анимация `width`, `top`, `margin` вызывает reflow на каждом кадре → дёрганье. `will-change: transform` заранее выносит элемент в отдельный слой, но злоупотреблять нельзя — каждый слой ест видеопамять. Учитывай `prefers-reduced-motion`. Подробнее о конвейере — в [Как работает браузер](/frontend/browser).

## В MiniCloud

- [packages/ui-tokens/tokens.css](https://github.com/ScobarDen/minicloud/blob/main/packages/ui-tokens/tokens.css) — дизайн-токены на CSS-переменных: цвета, отступы, радиусы, шрифты и по цвету на каждый статус сервера (`--mc-status-running` и т. д.). Импортируется один раз во всех трёх фронтах. Это ответ на вопрос «как поделить стиль между Vue и React без общей библиотеки компонентов»: компоненты не поделить, переменные — можно (см. ADR-0006).
- [apps/panel/src/styles/main.scss](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/styles/main.scss) — глобальные БЭМ-блоки `page`, `card`, `button`, `field`, `alert`, `table` на SCSS с `&__` и `&--`.
- [apps/panel/src/components/StatusBadge.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/components/StatusBadge.vue) — scoped SCSS, БЭМ-модификатор на статус, локальная CSS-переменная `--badge-color` через `:style` со ссылкой на токен, `color-mix()` для полупрозрачного фона, `::before`-точка с `@keyframes`-пульсацией только на `opacity` для переходных статусов.
- [apps/panel/src/views/OrderView.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/views/OrderView.vue) — `fieldset`/`legend` для группы радиокнопок, сетка тарифов `repeat(auto-fill, minmax(200px, 1fr))`, скрытый радио-инпут с `position: absolute; opacity: 0` (остаётся доступным с клавиатуры, в отличие от `display: none`).
- [apps/site/pages/index.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/site/pages/index.vue) — адаптивная сетка тарифов `repeat(auto-fit, minmax(240px, 1fr))` без единой media query; карточка [PlanCard.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/site/components/PlanCard.vue) — семантичный `article` с flex-колонкой.
- [apps/site/pages/register.vue](https://github.com/ScobarDen/minicloud/blob/main/apps/site/pages/register.vue) — `novalidate` + своя валидация, `autocomplete="new-password"`.
- [apps/support/src/styles.css](https://github.com/ScobarDen/minicloud/blob/main/apps/support/src/styles.css) — обычный CSS с БЭМ-именами поверх тех же токенов (без CSS Modules и Tailwind — намеренно).

Чего нет и что бы добавил: тёмной темы (переопределение токенов в `prefers-color-scheme: dark` — ноль изменений в компонентах), `prefers-reduced-motion` для пульсации бейджа, `:focus-visible` стилей для кнопок, `@layer` для порядка reset → tokens → components.

## Вопросы на собеседовании

::: details Что такое box model и чем content-box отличается от border-box?
Элемент состоит из content, padding, border и margin. При `content-box` (по умолчанию) `width` задаёт только контент, padding и border добавляются сверху. При `border-box` `width` включает padding и border, контент сжимается. `border-box` обычно включают глобально, потому что так предсказуемее.
:::

::: details Посчитай специфичность `#nav .item a:hover`.
Один id, один класс + один псевдокласс, один тег: (1, 2, 1). Сравнивается слева направо, поэтому любой селектор с id перебьёт любое количество классов. Inline-стили сильнее, `!important` — ещё сильнее, а `:where()` обнуляет специфичность.
:::

::: details Почему z-index: 9999 не помогает?
Потому что `z-index` сравнивается только внутри одного stacking context. Если предок создал контекст (`z-index` + позиционирование, `transform`, `opacity` меньше 1, `filter`), то весь его контент находится на уровне этого предка. Решение — вынести элемент из этого контекста (портал/Teleport в `body`) или убрать создание контекста у предка.
:::

::: details Flex или grid — когда что?
Flex — одномерный, для выравнивания вдоль одной оси, размер идёт от контента: навбар, тулбар, элементы карточки. Grid — двумерный, сначала задаёшь сетку, потом раскладываешь: каркас страницы, сетка карточек, форма «лейбл — значение». Обычно grid снаружи, flex внутри компонентов.
:::

::: details Как отцентрировать div по горизонтали и вертикали?
`display: grid; place-items: center` на родителе — самый короткий способ. Или flex с `justify-content` и `align-items: center`. Для абсолютного позиционирования — `top/left: 50%` + `transform: translate(-50%, -50%)`, или `inset: 0; margin: auto` при известном размере. Только по горизонтали блок с шириной — `margin: 0 auto`.
:::

::: details Чем отличаются position absolute, fixed и sticky?
`absolute` — вне потока, относительно ближайшего позиционированного предка. `fixed` — вне потока, относительно вьюпорта (но предок с `transform` ломает это). `sticky` — в потоке как relative, пока скролл не дошёл до порога, потом прилипает в пределах родителя. Sticky ломается от `overflow` у предка.
:::

::: details rem vs em vs px?
`px` — абсолютный CSS-пиксель. `rem` — от размера шрифта корня, масштабируется с пользовательской настройкой шрифта, хорош для типографики и отступов. `em` — от размера шрифта текущего элемента, удобен для компонентов, которые масштабируются целиком, но компаундится при вложенности.
:::

::: details Почему 100vh на мобильных — плохо и что использовать?
На мобильных `100vh` считается по максимальной высоте вьюпорта, когда адресная строка спрятана, поэтому низ блока уходит под панель браузера. `100dvh` (dynamic) меняется вместе с видимой областью, `100svh` — минимальная, `100lvh` — максимальная.
:::

::: details Что такое container queries и зачем они, если есть media queries?
Media queries реагируют на размер окна, container queries — на размер контейнера компонента. Это позволяет делать по-настоящему переиспользуемые компоненты: карточка в узком сайдбаре и в широкой колонке выглядит по-разному без знания о странице. Контейнер объявляется через `container-type: inline-size`.
:::

::: details Чем CSS-переменные отличаются от переменных SCSS?
SCSS-переменные подставляются при компиляции и исчезают. CSS custom properties живут в рантайме, наследуются по DOM, их можно переопределить в поддереве, в media query или из JS. Поэтому темизация и дизайн-токены делаются на CSS-переменных — как `ui-tokens` в MiniCloud.
:::

::: details Как работают scoped-стили во Vue и чем это отличается от CSS Modules?
Vue добавляет уникальный атрибут `data-v-хеш` к элементам компонента и дописывает его в селекторы, так что стили не утекают наружу. CSS Modules переименовывают сами классы в уникальные хеши при сборке, а в коде ты обращаешься к `styles.className`. В scoped корень дочернего компонента получает атрибут родителя, а глубже нужно `:deep()`.
:::

::: details Что такое БЭМ и какую проблему решает?
Соглашение `block__element--modifier` (Блок, Элемент, Модификатор). Решает конфликты имён в глобальном CSS и держит специфичность плоской (каждый селектор — один класс), поэтому не нужны `!important` и войны специфичности. Минус — длинные имена и дисциплина вручную.
:::

::: details CSS-in-JS vs Tailwind vs CSS Modules?
CSS Modules — изоляция при сборке без рантайма, классический надёжный выбор. CSS-in-JS (styled-components) удобен для динамики от props, но платит рантаймом и плохо дружит со стримингом SSR и Server Components. Tailwind — утилиты в разметке, быстрая разработка и маленький CSS, но разметка разрастается. Выбор зависит от команды; тренд — zero-runtime решения и Tailwind.
:::

::: details Почему анимировать transform лучше, чем left/top?
`left`/`top`/`width` меняют геометрию — каждый кадр вызывает layout и paint в главном потоке. `transform` и `opacity` обрабатываются на этапе composite, часто на GPU и вне главного потока, поэтому анимация плавная даже при занятом JS.
:::

::: details transition или animation?
`transition` — плавный переход между двумя состояниями при изменении свойства, нужен триггер. `animation` с `@keyframes` — многошаговая, может стартовать сама, повторяться бесконечно и менять направление. Пульсирующий индикатор статуса — animation, подсветка кнопки на hover — transition.
:::

::: details Зачем семантическая вёрстка?
Скринридеры объявляют роли (кнопка, навигация, заголовок), поисковики лучше понимают структуру, работают Reader Mode и навигация с клавиатуры. Тесты на Testing Library ищут элементы по ролям — семантика делает их стабильнее. Нативные `button`, `a`, `input` бесплатно дают фокус и обработку клавиш.
:::

## Шпаргалка

- Box model: content → padding → border → margin; `box-sizing: border-box` глобально.
- Специфичность (id, класс/атрибут/псевдокласс, тег/псевдоэлемент); inline сильнее, `!important` ещё сильнее; `:where()` = 0.
- Каскад: важность → `@layer` → специфичность → порядок.
- Наследуются текстовые свойства, не наследуются блочные.
- `absolute` от позиционированного предка, `fixed` от вьюпорта, `sticky` ломает `overflow` предка.
- Stacking context: `z-index` + позиция, `transform`, `opacity` меньше 1, `filter`, `isolation`.
- Flex — одна ось, grid — две; `place-items: center`; `repeat(auto-fit, minmax(240px, 1fr))`.
- `rem` для шрифтов, `dvh` вместо `vh` на мобильных, container queries для компонентов.
- CSS-переменные — рантайм и темы; SCSS — компиляция.
- БЭМ: `.block__elem--mod`; scoped во Vue — `data-v-*`; CSS Modules — хеш имён.
- Анимации: только `transform` и `opacity`; учитывай `prefers-reduced-motion`.

## Почитать

- [MDN: CSS](https://developer.mozilla.org/en-US/docs/Web/CSS)
- [MDN: Specificity](https://developer.mozilla.org/en-US/docs/Web/CSS/Specificity)
- [web.dev: Learn CSS](https://web.dev/learn/css)
- [web.dev: Learn HTML](https://web.dev/learn/html)
- [learn.javascript.ru](https://learn.javascript.ru/)
- [Vue: SFC CSS Features](https://vuejs.org/api/sfc-css-features.html)
