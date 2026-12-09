# Аутентификация и безопасность

Облачный провайдер — это чужие деньги и чужие серверы, поэтому безопасность спросят обязательно: сессии vs JWT, где хранить токены, как хешировать пароли, как устроены RBAC и OAuth, и пройдутся по OWASP Top 10 — SQL-инъекции, XSS, CSRF, IDOR. Хороший ответ всегда заканчивается «а в нашем проекте сделано так, а улучшил бы вот так».

## Аутентификация vs авторизация

- **Аутентификация (authentication, AuthN)** — «кто ты?». Логин+пароль, токен, сертификат, второй фактор (2FA/MFA). Провал → **401**.
- **Авторизация (authorization, AuthZ)** — «что тебе можно?». Роли, права, владение ресурсом. Провал → **403** (или 404, если прячем существование).

Аналогия: паспорт на входе в бизнес-центр — аутентификация; пропуск только на третий этаж — авторизация.

## Сессии на сервере vs JWT

**Сессия (stateful)**: после логина сервер создаёт запись `sessionId → userId` (в Redis/БД) и отдаёт `sessionId` в cookie. На каждый запрос — поиск сессии.

**JWT (JSON Web Token, stateless)**: сервер подписывает токен с данными пользователя и отдаёт клиенту. На каждый запрос — только проверка подписи, без похода в хранилище.

| Что                   | Серверная сессия                   | JWT                                              |
| --------------------- | ---------------------------------- | ------------------------------------------------ |
| Где состояние         | на сервере (Redis/БД)              | в самом токене                                   |
| Проверка              | поиск в хранилище на каждый запрос | криптографическая проверка подписи               |
| Отзыв (logout, бан)   | удалить запись — мгновенно         | **нельзя** до `exp` без чёрного списка           |
| Масштабирование       | нужно общее хранилище сессий       | любой инстанс проверяет сам                      |
| Размер                | короткий id                        | сотни байт, едут с каждым запросом               |
| Межсервисная передача | неудобно                           | удобно: сервисы проверяют токен публичным ключом |
| Типичное хранение     | `HttpOnly` cookie                  | заголовок `Authorization: Bearer` или cookie     |

### Структура JWT

Три части в base64url через точку: `header.payload.signature`.

```json
// header
{ "alg": "HS256", "typ": "JWT" }
// payload (claims)
{
  "sub": "3f1c...",          // subject: id пользователя
  "email": "customer@minicloud.local",
  "role": "customer",
  "type": "access",
  "iat": 1765270800,         // issued at
  "exp": 1765271700          // expiration: через 15 минут
}
// signature = HMACSHA256(base64url(header) + "." + base64url(payload), secret)
```

Стандартные claims: `sub`, `exp`, `iat`, `nbf` (not before), `iss` (issuer), `aud` (audience), `jti` (id токена — для чёрного списка).

::: danger
Payload **не зашифрован** — только подписан. Любой декодирует его на jwt.io. Никаких паролей и персональных данных в токене.
:::

### HS256 vs RS256

| Что                 | HS256 (HMAC + SHA-256)                                | RS256 / ES256 (асимметричные)                 |
| ------------------- | ----------------------------------------------------- | --------------------------------------------- |
| Ключи               | один общий секрет                                     | приватный подписывает, публичный проверяет    |
| Кто может проверить | только тот, у кого секрет (а он же может и подписать) | кто угодно с публичным ключом (JWKS)          |
| Когда               | один сервис выпускает и проверяет                     | несколько сервисов, внешний identity provider |

::: warning Подводные камни

- Атака `alg: none` и подмена RS256→HS256 (публичный ключ как HMAC-секрет): библиотеку надо настраивать на **конкретный** разрешённый алгоритм.
- Слабый секрет HS256 брутфорсится офлайн по любому перехваченному токену. Секрет — длинная случайная строка из env.
  :::

### Access + refresh

Раз JWT нельзя отозвать, его делают **короткоживущим**:

- **Access token** — 5–15 минут, едет с каждым запросом. Утёк — ущерб ограничен по времени.
- **Refresh token** — дни/недели, отправляется только на `POST /auth/refresh` за новой парой.

```mermaid
sequenceDiagram
    participant C as Клиент
    participant A as api
    C->>A: POST /auth/login
    A-->>C: accessToken (15 мин) + refreshToken (7 дней)
    C->>A: GET /servers, Authorization: Bearer access
    A-->>C: 200
    Note over C,A: прошло 15 минут
    C->>A: GET /servers, Bearer access (протух)
    A-->>C: 401
    C->>A: POST /auth/refresh {refreshToken}
    A-->>C: новая пара
    C->>A: повтор GET /servers
    A-->>C: 200
```

**Ротация refresh-токенов (refresh token rotation)**: каждый refresh выдаёт **новый** refresh, а старый помечается использованным в БД. Если старый пришёл повторно — значит, его украли: отзываем всё семейство токенов пользователя (reuse detection). Это требует таблицы refresh-токенов — то есть refresh становится stateful, и это нормально: он нужен редко.

### Где хранить токены в браузере

| Вариант                             | Плюсы                                                | Минусы                                                                          |
| ----------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| `localStorage`                      | просто, переживает перезагрузку, не нужен CSRF-токен | любой XSS читает токен и уносит его на свой сервер                              |
| Память (переменная JS)              | XSS не украдёт после перезагрузки                    | теряется при F5 — нужен refresh из cookie                                       |
| `HttpOnly; Secure; SameSite` cookie | JS не видит → XSS не украдёт; работает на SSR        | браузер шлёт сам → нужна защита от CSRF; нужен один сайт или CORS с credentials |

Распространённая «правильная» схема: **access в памяти, refresh в `HttpOnly; Secure; SameSite=Strict` cookie с `Path=/api/auth/refresh`**. Или полностью сессия на cookie через BFF (backend for frontend).

::: tip Честный ответ
XSS опасен при любом хранении: даже если токен не украсть, скрипт атакующего может слать запросы от имени пользователя прямо из его вкладки. HttpOnly-cookie сужает ущерб (токен не уносят наружу), но главная защита — не допускать XSS.
:::

## OAuth 2.0 и OpenID Connect

- **OAuth 2.0** — протокол **делегирования доступа**: «приложение X может читать мой GitHub от моего имени», не зная моего пароля. Выдаёт access token.
- **OIDC (OpenID Connect)** — слой **аутентификации** поверх OAuth: добавляет `id_token` (JWT с данными о пользователе) и `/userinfo`. «Войти через Google» — это OIDC.

Роли: resource owner (пользователь), client (приложение), authorization server (Google, Keycloak), resource server (API).

**Authorization Code + PKCE** — стандартный поток для SPA и мобилок (implicit flow устарел):

```mermaid
sequenceDiagram
    participant U as Браузер
    participant App as Приложение (client)
    participant AS as Authorization server
    App->>App: code_verifier = random, code_challenge = SHA256(verifier)
    App->>U: redirect на /authorize?client_id&redirect_uri&code_challenge&state
    U->>AS: логин и согласие
    AS-->>U: redirect на redirect_uri?code=...&state=...
    U->>App: code
    App->>AS: POST /token {code, code_verifier}
    AS-->>App: access_token (+ id_token, refresh_token)
```

PKCE (Proof Key for Code Exchange) защищает от перехвата `code`: обменять его на токен может только тот, у кого есть исходный `code_verifier`. `state` защищает от CSRF на redirect.

Другие потоки: **Client Credentials** — сервис-сервис без пользователя; **Device Code** — телевизоры и CLI.

## Хеширование паролей

Пароли **не шифруют** (шифр обратим) и **не хешируют быстрыми хешами**. Используют медленные адаптивные функции с солью:

| Алгоритм | Суть                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------ |
| bcrypt   | cost factor (rounds); соль встроена в хеш; обрезает ввод на 72 байтах                                  |
| scrypt   | медленный + требует много памяти                                                                       |
| Argon2id | победитель Password Hashing Competition, настраиваются время, память, параллелизм — рекомендация OWASP |
| PBKDF2   | много итераций HMAC; FIPS-совместим                                                                    |

**Почему не SHA-256**: он создан быть быстрым — видеокарта считает миллиарды хешей в секунду, и база утёкших хешей перебирается по словарю за часы. Медленная функция делает каждую попытку дорогой.

**Соль (salt)** — случайная строка, уникальная для каждого пароля, хранится рядом с хешем. Делает бесполезными радужные таблицы (rainbow tables) и прячет одинаковые пароли. **Перец (pepper)** — общий секрет вне БД (в env), дополнительно.

```ts
import * as bcrypt from 'bcryptjs';

const hash = await bcrypt.hash(password, 10); // $2a$10$<22 символа соли><хеш>
const ok = await bcrypt.compare(password, hash); // соль bcrypt достаёт из самого хеша
```

::: warning
bcrypt молча обрезает пароль после 72 байт — ограничь длину в валидации (`@MaxLength(72)`), иначе два длинных пароля с общим началом будут равны. И сравнивай хеши только через `compare` (константное время), а не через `===`.
:::

## RBAC vs ABAC

| Что            | RBAC (Role-Based Access Control)                  | ABAC (Attribute-Based Access Control)                                           |
| -------------- | ------------------------------------------------- | ------------------------------------------------------------------------------- |
| Решение по     | роли пользователя: `admin`, `support`, `customer` | атрибутам субъекта, ресурса, действия, окружения                                |
| Пример правила | «support может искать серверы»                    | «владелец может останавливать свой сервер в рабочее время из своей организации» |
| Плюсы          | просто, понятно, легко аудировать                 | гибко, выражает владение и контекст                                             |
| Минусы         | взрыв ролей, не выражает «свой ресурс»            | сложнее отлаживать и тестировать                                                |

На практике почти всегда гибрид: RBAC на уровне маршрутов + проверка владения (атрибут `ownerId`) в сервисе. Для сложных случаев — движки политик (CASL, OPA, Casbin).

## OWASP Top 10 кратко

OWASP Top 10 (редакция 2021) — рейтинг самых частых классов уязвимостей веба:

| #   | Категория                                  | Пример                                                              |
| --- | ------------------------------------------ | ------------------------------------------------------------------- |
| A01 | Broken Access Control                      | IDOR: `GET /servers/чужой-id`, нет проверки роли                    |
| A02 | Cryptographic Failures                     | пароли в SHA-1, HTTP без TLS, секреты в коде                        |
| A03 | Injection                                  | SQL/NoSQL/command injection, XSS                                    |
| A04 | Insecure Design                            | нет rate limit на логин, нет лимитов в бизнес-логике                |
| A05 | Security Misconfiguration                  | дефолтные пароли, открытый Swagger/админка, стектрейсы наружу       |
| A06 | Vulnerable and Outdated Components         | старые пакеты с CVE                                                 |
| A07 | Identification and Authentication Failures | брутфорс, слабые пароли, вечные токены                              |
| A08 | Software and Data Integrity Failures       | непроверенные обновления, небезопасная десериализация, supply chain |
| A09 | Security Logging and Monitoring Failures   | атаку никто не заметил                                              |
| A10 | SSRF                                       | сервер ходит по URL, который прислал пользователь                   |

### SQL injection

Пользовательский ввод склеивается со строкой SQL и меняет смысл запроса.

```ts
// ПЛОХО: q = "' OR 1=1 --" вернёт всех пользователей
await ds.query(`SELECT * FROM users WHERE email LIKE '%${q}%'`);

// ХОРОШО: параметры экранирует драйвер, ввод никогда не становится кодом
await ds.query('SELECT * FROM users WHERE email LIKE ?', [`%${q}%`]);

// TypeORM QueryBuilder с именованными параметрами
qb.andWhere('(server.name LIKE :q OR owner.email LIKE :q)', { q: `%${q}%` });

// find-опции тоже параметризуются
repo.findOneBy({ email });
```

::: warning
Параметры работают только для **значений**. Имена колонок и направление сортировки (`ORDER BY ${sort}`) параметром не передать — только белый список: `const column = { name: 'server.name', created: 'server.createdAt' }[sort]`.
:::

### XSS (Cross-Site Scripting)

Атакующий заставляет страницу выполнить его JS в контексте твоего сайта — с доступом к DOM, localStorage и запросам от имени пользователя.

| Тип       | Откуда скрипт                                                                     |
| --------- | --------------------------------------------------------------------------------- |
| Stored    | сохранён в БД (имя сервера, комментарий тикета) и показан другим                  |
| Reflected | из параметра URL сразу в ответ сервера (`/search?q=<script>`)                     |
| DOM-based | клиентский JS берёт данные из `location.hash`/`postMessage` и пишет в `innerHTML` |

Защита:

- **Экранирование при выводе** по контексту (HTML, атрибут, URL, JS). React (`{value}` в JSX) и Vue (интерполяция в шаблоне) экранируют автоматически.
- Опасные лазейки: `dangerouslySetInnerHTML` в React, `v-html` во Vue, `innerHTML`, `href="javascript:..."`. Если очень надо — санитизировать через DOMPurify.
- **CSP (Content Security Policy)** — заголовок, который разрешает скрипты только с указанных источников и запрещает inline:

```http
Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'
```

- `HttpOnly` cookie — чтобы XSS хотя бы не унёс сессию.
- Валидация входа (имя сервера в MiniCloud — только `[a-z0-9-]`) — дополнительный слой, не замена экранированию.

### CSRF (Cross-Site Request Forgery)

Чужой сайт заставляет браузер пользователя отправить запрос на твой сайт, и браузер **сам прикладывает cookie**. Работает только там, где аутентификация автоматическая (cookie, Basic).

```html
<!-- на evil.com -->
<form action="https://bank.example/transfer" method="POST">
  <input name="to" value="attacker" /><input name="amount" value="1000" />
</form>
<script>
  document.forms[0].submit();
</script>
```

Защита:

- `SameSite=Lax`/`Strict` на сессионной cookie — главная современная мера.
- CSRF-токен (synchronizer token или double-submit cookie) в форме/заголовке.
- Проверка `Origin`/`Referer` на изменяющих запросах.
- Не менять состояние через GET.

::: tip
Если токен передаётся в `Authorization: Bearer` из JS (как в MiniCloud), CSRF не страшен: чужой сайт не может прочитать localStorage и выставить заголовок. Обратная сторона — выше риск при XSS.
:::

### SSRF (Server-Side Request Forgery)

Сервер делает запрос по URL от пользователя (webhook, «загрузить аватар по ссылке», «импорт образа по URL» — очень облачная история), а атакующий подсовывает `http://169.254.169.254/latest/meta-data/` (метаданные облака с ключами) или `http://localhost:6379`.

Защита: allowlist доменов/схем, резолвить DNS и запрещать приватные и link-local диапазоны (`10.0.0.0/8`, `127.0.0.0/8`, `169.254.0.0/16`, `::1`) — **после** резолва и на каждом редиректе (DNS rebinding), отдельный egress-прокси, IMDSv2 в AWS.

### IDOR (Insecure Direct Object Reference)

Самая частая дыра в API: клиент меняет id в URL и получает чужой объект, потому что сервер проверил «залогинен ли», но не «твоё ли это».

```ts
// ПЛОХО
return this.servers.findOneBy({ id });

// ХОРОШО: владение проверяется всегда, в одном месте
async getVisible(user: JwtPayload, id: string): Promise<ServerEntity> {
  const server = await this.servers.findOneBy({ id });
  // 404, а не 403: 403 подтвердил бы, что такой id существует
  if (!server || (user.role !== 'support' && server.ownerId !== user.sub)) {
    throw new NotFoundException('Server not found');
  }
  return server;
}
```

**Почему 404, а не 403.** 403 говорит «ресурс есть, но не твой» — это утечка информации: можно перебирать id и узнавать, какие существуют (а иногда — сколько клиентов у провайдера). 404 одинаков для «нет» и «не твоё». UUID вместо автоинкремента дополнительно усложняет перебор, но **не заменяет** проверку.

### Mass assignment

Клиент присылает лишние поля, а сервер слепо копирует тело в сущность:

```ts
// ПЛОХО: тело {"name":"x","role":"support"} сделает пользователя саппортом
await repo.save(repo.create(req.body));
```

Защита — явные DTO и белый список полей:

```ts
new ValidationPipe({
  whitelist: true, // вырезать поля без декораторов валидации
  forbidNonWhitelisted: true, // а лучше — ответить 400
  transform: true,
});
```

### Секреты

- Только в переменных окружения или секрет-хранилище (HashiCorp Vault, AWS Secrets Manager, Docker/K8s secrets). Никогда в коде и в git.
- `.env` в `.gitignore`, в репозитории — `.env.example` с плейсхолдерами.
- Утёкший в git секрет считается скомпрометированным навсегда (история!) — ротировать, а не просто удалить коммит.
- Сканеры: gitleaks, GitHub secret scanning. Разные секреты для разных окружений и назначений.

### HTTPS/TLS

TLS даёт конфиденциальность, целостность и подлинность сервера. Без него токены и пароли читаются в любом Wi-Fi. Плюс `Strict-Transport-Security: max-age=63072000; includeSubDomains` (HSTS) — браузер больше никогда не пойдёт по HTTP. Внутри сети — mTLS между сервисами или хотя бы TLS до БД.

### Заголовки безопасности (helmet)

```ts
import helmet from 'helmet';
app.use(helmet());
```

`helmet` ставит набор заголовков: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff` (не угадывать MIME), `X-Frame-Options`/`frame-ancestors` (от clickjacking), `Referrer-Policy`, `Cross-Origin-Opener-Policy`, и убирает `X-Powered-By: Express`.

### Rate limiting и брутфорс

- Лимит на `/auth/login` по IP **и** по аккаунту, прогрессивная задержка, временная блокировка, CAPTCHA после N ошибок.
- Одинаковый ответ на «нет пользователя» и «неверный пароль» — защита от перебора email (user enumeration).
- `@nestjs/throttler` + Redis, или `limit_req` в nginx.
- Медленный хеш пароля сам по себе тормозит перебор, но и делает логин удобной DoS-целью — лимит нужен всё равно.

### Валидация на сервере — обязательно

Фронтовая валидация — для UX. Серверная — для безопасности: любой запрос можно отправить curl'ом в обход UI. Проверять типы, длины, форматы, диапазоны, права и бизнес-правила.

## В MiniCloud

- [auth.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/auth/auth.service.ts) — bcrypt с 10 раундами; access (15 мин) и refresh (7 дней) с **разными секретами** и полем `type`; одинаковая ошибка «Invalid email or password» против перебора email; при refresh пользователь перечитывается из БД, так что смена роли вступает в силу. Честно задокументировано упрощение: refresh-токены не хранятся и не ротируются — отозвать нельзя.
- [auth.dto.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/auth/dto/auth.dto.ts) — `@MaxLength(72)` на пароль из-за bcrypt, `@IsJWT()` на refresh.
- [jwt-auth.guard.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/auth/jwt-auth.guard.ts) — глобальный guard: всё защищено по умолчанию, `@Public()` открывает. Проверяет подпись и `type === 'access'`. Токен из `?access_token=` принимается **только** на SSE-маршруте с `@AllowQueryToken()`, потому что `EventSource` не умеет заголовки; везде остальном токены в URL оседали бы в логах.
- [roles.guard.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/auth/roles.guard.ts) — RBAC: `@Roles('support')` на `SupportController`, роль берётся из JWT без похода в БД (компромисс: смена роли — через ≤15 минут).
- [servers.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) — защита от IDOR: `getVisible()` отдаёт 404 на чужой сервер; в `list()` фильтр по `ownerId` прямо в запросе. Есть unit-тест «hides another customer's server behind 404».
- [user.entity.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/users/entities/user.entity.ts) — `passwordHash` с `select: false`; единственный запрос, который его выбирает, — `findByEmailWithPassword` в [users.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/users/users.service.ts) через QueryBuilder с параметром `:email`. Мапперы в [mappers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/mappers.ts) не дают сущности с хешем уйти в ответ.
- [support.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/support/support.service.ts) — поиск с `LIKE :q` через именованные параметры, с явным комментарием «никогда не склеивайте ввод со строкой SQL».
- [configure-app.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/configure-app.ts) — `ValidationPipe` с `whitelist` + `forbidNonWhitelisted` против mass assignment; CORS только с явным списком origin.
- [all-exceptions.filter.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/all-exceptions.filter.ts) — 500 наружу как «Something went wrong», стек — только в лог.
- Токены во фронтах — в `localStorage` ([panel/src/stores/auth.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/panel/src/stores/auth.ts)), с одним общим refresh на пачку одновременных 401. Секреты — из env ([config.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/config.ts), `.env.example` с `change-me-*`).

**Что бы улучшил (готовый ответ на «что бы ты поменял»):**

1. Refresh в `HttpOnly; Secure; SameSite=Strict` cookie на `Path=/api/v1/auth`, access — в памяти; фронты и так same-origin через nginx, так что CORS с credentials не нужен.
2. Таблица refresh-токенов с ротацией и reuse detection → честный logout и «выйти на всех устройствах».
3. Для SSE вместо токена в query — одноразовый короткий тикет или cookie.
4. `helmet` с CSP, `@nestjs/throttler` на `/auth/*`, HTTPS + HSTS на внешнем прокси.
5. Падать на старте, если `JWT_*_SECRET` — дефолтное `change-me` в production.
6. Argon2id вместо bcrypt (снимает и ограничение 72 байт).

## Вопросы на собеседовании

::: details Чем аутентификация отличается от авторизации?
Аутентификация — установить личность (логин, токен), ошибка 401. Авторизация — решить, можно ли этой личности конкретное действие над конкретным ресурсом, ошибка 403 (или 404, чтобы не раскрывать существование).
:::

::: details Сессии или JWT?
Сессии проще отзывать и безопаснее по умолчанию с HttpOnly-cookie, но требуют общего хранилища. JWT не требует хранилища и удобен между сервисами, но его нельзя отозвать до `exp`. Компромисс — короткий access JWT + stateful refresh-токен с ротацией.
:::

::: details Почему JWT нельзя отозвать и что с этим делать?
Проверка — только подпись и `exp`, сервер не хранит список выданных токенов. Варианты: короткий срок жизни access, чёрный список по `jti` в Redis до истечения, версия токенов у пользователя (`tokenVersion` в claims и в БД), отзыв refresh-токенов.
:::

::: details Что лежит в JWT и можно ли туда класть email?
Header, payload, signature. Payload только подписан, не зашифрован — его видит любой. Email можно, если это не проблема приватности; пароли, номера карт и секреты — никогда. Если нужна конфиденциальность — JWE.
:::

::: details HS256 или RS256?
HS256 — симметричный общий секрет: подходит, когда выпускает и проверяет один сервис. RS256/ES256 — подпись приватным ключом, проверка публичным: другие сервисы могут проверять токены, но не выпускать. Для микросервисов и SSO — асимметричные с JWKS.
:::

::: details Где хранить токен в SPA?
localStorage — просто, но доступно любому XSS. HttpOnly-cookie — недоступна JS, но нужна защита от CSRF через SameSite. Популярная схема: access в памяти, refresh в HttpOnly-cookie. В MiniCloud оба токена в localStorage — осознанное упрощение, я бы перенёс refresh в cookie.
:::

::: details Как работает ротация refresh-токенов?
Каждый refresh выдаёт новую пару, старый refresh помечается использованным. Если старый приходит снова — его украли: отзываем все токены этой цепочки и заставляем перелогиниться. Требует хранить refresh-токены (или их хеши) в БД.
:::

::: details Что такое OAuth 2.0 и чем отличается OIDC?
OAuth — делегирование доступа к ресурсам: приложение получает access token на ограниченные права. OIDC — аутентификация поверх OAuth: id_token с данными о пользователе. Для SPA — Authorization Code + PKCE.
:::

::: details Зачем PKCE?
Чтобы перехваченный authorization code был бесполезен. Клиент генерирует случайный `code_verifier`, на `/authorize` шлёт его хеш, а на `/token` — оригинал. Сервер сверяет — без verifier code не обменять.
:::

::: details Как хранить пароли? Почему не SHA-256?
Медленным адаптивным хешем с уникальной солью: Argon2id, bcrypt, scrypt. SHA-256 быстрый — GPU перебирает миллиарды вариантов в секунду. Соль защищает от радужных таблиц и одинаковых хешей для одинаковых паролей.
:::

::: details RBAC или ABAC?
RBAC — права по ролям, просто и прозрачно. ABAC — по атрибутам (владелец, организация, время), гибче. Обычно гибрид: роли на маршрутах, владение в сервисе. В MiniCloud — `@Roles('support')` + проверка `ownerId` в `getVisible`.
:::

::: details Почему на чужой ресурс 404, а не 403?
403 подтверждает существование ресурса — утечка информации и возможность перебора. 404 не отличает «нет» от «не твоё». Это защита от IDOR и перечисления.
:::

::: details Как защититься от SQL-инъекций?
Параметризованные запросы / prepared statements, ORM и QueryBuilder с параметрами. Для того, что нельзя параметризовать (имена колонок, ORDER BY) — белые списки. Плюс минимальные права пользователя БД.
:::

::: details Какие бывают XSS и как от них защищаются React и Vue?
Stored, reflected, DOM-based. React и Vue экранируют значения при интерполяции, поэтому текст пользователя не станет HTML. Дыры — `dangerouslySetInnerHTML`, `v-html`, `href` с `javascript:`. Дополнительно — CSP, санитизация DOMPurify, HttpOnly-cookie.
:::

::: details Что такое CSRF и как защититься?
Чужой сайт заставляет браузер отправить запрос с автоматически приложенной cookie. Защита: `SameSite=Lax/Strict`, CSRF-токены, проверка Origin, никаких изменений через GET. При Bearer-токене в заголовке CSRF не работает.
:::

::: details Что такое SSRF и почему это важно для облака?
Сервер делает запрос по адресу от пользователя и может попасть во внутреннюю сеть или на сервис метаданных облака с ключами. Защита: allowlist, запрет приватных IP после резолва DNS и на каждом редиректе, изолированный egress.
:::

::: details Что такое mass assignment?
Копирование тела запроса в модель целиком, когда клиент может выставить поля вроде `role` или `ownerId`. Защита — DTO с белым списком: в Nest `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })`.
:::

::: details Как хранить секреты?
В env или секрет-менеджере, вне репозитория, разные на окружения, с ротацией. В git — только `.env.example`. Утёкший в историю секрет — ротировать.
:::

::: details Как защитить логин от брутфорса?
Rate limit по IP и по аккаунту, прогрессивные задержки/блокировки, CAPTCHA, 2FA, одинаковые ошибки для неверного email и пароля, мониторинг аномалий.
:::

::: details Что делает helmet?
Ставит заголовки безопасности: CSP, HSTS, `X-Content-Type-Options: nosniff`, защиту от фрейминга, Referrer-Policy, убирает `X-Powered-By`.
:::

## Шпаргалка

- AuthN — кто ты (401), AuthZ — что можно (403/404).
- JWT = header.payload.signature; payload не шифрован; claims `sub`, `exp`, `iat`, `jti`.
- HS256 — общий секрет; RS256/ES256 — приватный подписывает, публичный проверяет.
- JWT не отозвать → короткий access + refresh с ротацией в БД.
- localStorage → риск XSS; HttpOnly-cookie → риск CSRF (лечится SameSite).
- OAuth — делегирование, OIDC — аутентификация (id_token); SPA — Code + PKCE.
- Пароли: Argon2id/bcrypt + соль; не SHA-256; bcrypt режет на 72 байтах.
- RBAC — роли, ABAC — атрибуты; на практике гибрид.
- IDOR → проверка владения в сервисе, 404 на чужое.
- SQLi → параметры; колонки/сортировка → белый список.
- XSS → экранирование, CSP, осторожно с `v-html`/`dangerouslySetInnerHTML`.
- CSRF → SameSite, токены, Origin. SSRF → allowlist, запрет приватных IP.
- Mass assignment → `whitelist` + `forbidNonWhitelisted`.
- Секреты — env/vault; helmet; throttler на логин; HTTPS + HSTS.

## Почитать

- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/)
- [NestJS: Authentication](https://docs.nestjs.com/security/authentication)
- [MDN: Web security](https://developer.mozilla.org/en-US/docs/Web/Security)
- [jwt.io: Introduction to JWT](https://jwt.io/introduction)
- [oauth.net: OAuth 2.0](https://oauth.net/2/)
