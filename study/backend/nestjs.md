# NestJS

NestJS прямо указан в вакансии, и api с worker MiniCloud написаны на нём. Спросят всё: модули и DI, жизненный цикл запроса (в каком порядке выполняются middleware, guards, interceptors, pipes, filters), как написать guard с кастомным декоратором, как работает ValidationPipe, scopes провайдеров, lifecycle hooks, интеграция с TypeORM, тестирование. Эта страница — самая важная в разделе.

## Философия

NestJS — фреймворк для серверных приложений на Node и TypeScript, вдохновлённый **Angular**: приложение делится на **модули**, классы помечаются **декораторами**, зависимости внедряются через **DI-контейнер** (Dependency Injection, IoC container). Под капотом — HTTP-платформа Express (по умолчанию) или Fastify.

Зачем: Express даёт свободу, и в большой команде каждый пишет по-своему. Nest навязывает структуру (controller → service → repository), даёт готовые точки расширения (guards, pipes, interceptors, filters) и делает код тестируемым: любую зависимость можно подменить моком.

```text
Controller  — принимает HTTP, валидирует вход, отдаёт ответ (тонкий)
Service     — бизнес-логика (провайдер)
Repository  — доступ к данным (TypeORM)
Module      — коробка, которая связывает их и решает, что видно снаружи
```

## Модули

Модуль — класс с `@Module()`, описывающий кусок приложения.

| Поле          | Что                                                                     |
| ------------- | ----------------------------------------------------------------------- |
| `imports`     | модули, чьи **экспортированные** провайдеры нужны здесь                 |
| `controllers` | контроллеры этого модуля                                                |
| `providers`   | провайдеры, которые создаёт DI-контейнер этого модуля                   |
| `exports`     | что из своих провайдеров (или импортированных модулей) видно импортёрам |

```ts
@Module({
  imports: [TypeOrmModule.forFeature([ServerEntity, ServerEventEntity]), PlansModule],
  controllers: [ServersController],
  providers: [ServersService],
  exports: [ServersService], // SupportModule переиспользует логику переходов
})
export class ServersModule {}
```

Провайдеры по умолчанию **инкапсулированы**: `ServersService` не виден в другом модуле, пока его не экспортировали и модуль не импортировали. Модули — синглтоны: импортировать `PlansModule` в десять мест можно, инстанс один.

### Глобальные модули

`@Global()` — экспортированные провайдеры видны везде без `imports`. Использовать для инфраструктуры (подключение к брокеру, конфиг), не для бизнес-модулей — иначе зависимости становятся невидимыми.

```ts
@Global()
@Module({
  providers: [RabbitService],
  exports: [RabbitService],
})
export class MessagingModule {}
```

### Динамические модули: forRoot / forFeature / register

Динамический модуль — модуль, который конфигурируется при импорте и возвращает `DynamicModule`.

- `forRoot(options)` — один раз в корне: подключение, глобальная конфигурация (`TypeOrmModule.forRoot`).
- `forFeature(...)` — в фичемодуле: что из общей конфигурации нужно здесь (`TypeOrmModule.forFeature([ServerEntity])` регистрирует репозитории).
- `register(options)` — конфигурация на каждый импорт (`JwtModule.register`).
- `forRootAsync({ useFactory, inject })` — конфигурация, зависящая от других провайдеров (например, `ConfigService`).

```ts
@Module({})
export class CacheModule {
  static forRoot(options: { ttlSeconds: number }): DynamicModule {
    return {
      module: CacheModule,
      global: true,
      providers: [{ provide: CACHE_OPTIONS, useValue: options }, CacheService],
      exports: [CacheService],
    };
  }
}

// app.module.ts
imports: [CacheModule.forRoot({ ttlSeconds: 60 })];
```

С Nest 9+ есть `ConfigurableModuleBuilder`, который генерирует `forRoot`/`forRootAsync` за тебя.

## Провайдеры и DI

Провайдер — всё, что DI-контейнер умеет создать и внедрить: сервисы, репозитории, фабрики, значения. `@Injectable()` говорит Nest, что у класса есть зависимости в конструкторе, которые надо разрешить.

```ts
@Injectable()
export class ServersService {
  constructor(
    @InjectRepository(ServerEntity) private readonly servers: Repository<ServerEntity>,
    private readonly dataSource: DataSource,
    private readonly plans: PlansService,
    private readonly rabbit: RabbitService,
  ) {}
}
```

DI работает по **токену**. Для класса токен — сам класс (Nest читает типы параметров конструктора через `reflect-metadata` и `emitDecoratorMetadata`). Для интерфейсов и значений токенов нет (интерфейсы стираются при компиляции) — нужен строковый/символьный токен и `@Inject(TOKEN)`.

### Виды провайдеров

```ts
providers: [
  // useClass: краткая запись — ServersService
  { provide: ServersService, useClass: ServersService },

  // useClass с подменой реализации по окружению
  { provide: PaymentGateway, useClass: isProd ? StripeGateway : FakeGateway },

  // useValue: готовое значение, конфиг, мок в тестах
  { provide: 'APP_CONFIG', useValue: config },

  // useFactory: создать с логикой и зависимостями (inject — что передать в фабрику)
  {
    provide: 'AMQP_CONNECTION',
    useFactory: async (cfg: ConfigService) => amqp.connect(cfg.get('RABBITMQ_URL')),
    inject: [ConfigService],
  },

  // useExisting: алиас на существующий провайдер (тот же инстанс)
  { provide: 'LOGGER', useExisting: AppLogger },
];
```

```ts
export const APP_CONFIG = Symbol('APP_CONFIG');

@Injectable()
export class SomeService {
  constructor(@Inject(APP_CONFIG) private readonly cfg: typeof config) {}
}
```

`@Optional()` — не падать, если провайдера нет. Асинхронная фабрика (`async useFactory`) задерживает старт приложения до резолва промиса — так удобно подключаться к ресурсам.

### Scopes

| Scope       | Инстанс                         | Когда                                                                  |
| ----------- | ------------------------------- | ---------------------------------------------------------------------- |
| `DEFAULT`   | один на приложение (синглтон)   | почти всегда                                                           |
| `REQUEST`   | новый на каждый входящий запрос | мультитенантность (подключение к БД клиента), данные запроса в глубине |
| `TRANSIENT` | новый для каждого потребителя   | логгер с контекстом потребителя                                        |

```ts
@Injectable({ scope: Scope.REQUEST })
export class TenantContext {
  constructor(@Inject(REQUEST) private readonly req: Request) {}
}
```

::: warning Цена REQUEST scope
Scope **всплывает вверх** по цепочке: если `ServersService` зависит от request-scoped провайдера, он тоже становится request-scoped, и контроллер тоже. На каждый запрос Nest пересоздаёт весь граф — минус производительность и плюс память. Для «данных запроса в глубине» лучше `AsyncLocalStorage` (пакет `nestjs-cls`). Request-scoped провайдеры также не работают в `onModuleInit` и в standalone-контексте без явного `ContextIdFactory`.
:::

### Циклические зависимости и forwardRef

A зависит от B, B зависит от A — Nest не может решить, кого создать первым, и падает с «can't resolve dependencies». Это почти всегда сигнал плохого дизайна: выдели общую логику в третий сервис или общайся событиями. Если очень надо:

```ts
// между провайдерами
constructor(@Inject(forwardRef(() => UsersService)) private users: UsersService) {}

// между модулями
@Module({ imports: [forwardRef(() => UsersModule)] })
```

::: tip
Ошибка «Nest can't resolve dependencies of the X (?, Y)» с `?` на месте параметра — классика. Причины: провайдер не в `providers`/не экспортирован из импортированного модуля, циклический импорт файлов (тип `undefined` на момент декорирования), `import type` вместо обычного импорта класса, отсутствует `@Injectable()`.
:::

## Контроллеры и декораторы

```ts
@ApiTags('servers')
@ApiBearerAuth()
@Controller('servers')
export class ServersController {
  constructor(private readonly servers: ServersService) {}

  @Get()
  list(@CurrentUser() user: JwtPayload, @Query() query: PageQueryDto) {
    /* ... */
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  create(
    @CurrentUser() user: JwtPayload,
    @Body() body: CreateServerDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    /* ... */
  }

  @Get(':id')
  get(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    /* ... */
  }

  @Delete(':id')
  @HttpCode(HttpStatus.ACCEPTED)
  remove(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    /* ... */
  }
}
```

| Декоратор                                              | Что                                                                                          |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `@Controller('path')`                                  | префикс маршрутов; можно `{ path, version }`                                                 |
| `@Get/@Post/@Put/@Patch/@Delete(path)`                 | метод и путь                                                                                 |
| `@Param('id')`, `@Query()`, `@Body()`, `@Headers('x')` | части запроса; можно с pipe вторым аргументом                                                |
| `@Req()`, `@Res()`                                     | сырые объекты платформы (с `@Res()` Nest не отправит ответ сам, если не `passthrough: true`) |
| `@HttpCode(202)`                                       | код успеха (по умолчанию 200, для POST — 201)                                                |
| `@Header('Cache-Control', 'no-store')`                 | заголовок ответа                                                                             |
| `@Redirect(url, 307)`                                  | редирект                                                                                     |
| `@Sse('stream')`                                       | Server-Sent Events: метод возвращает `Observable` событий                                    |

Обработчик может вернуть значение, промис или `Observable` — Nest сам сериализует в JSON.

::: warning

- Порядок маршрутов важен: `@Get('stream')` должен быть объявлен **до** `@Get(':id')`, иначе `stream` разберётся как id. В MiniCloud это учтено.
- `@Res()` без `passthrough` отключает interceptors на ответе и стандартную сериализацию — используй только когда реально нужен контроль (как в health-контроллере, где нужен динамический статус: там `@Res({ passthrough: true })`).
  :::

SSE в MiniCloud:

```ts
@Sse('stream')
@AllowQueryToken()
stream(@CurrentUser() user: JwtPayload): Observable<MessageEvent> {
  return this.rabbit.statusEvents$.pipe(
    filter((event) => user.role === 'support' || event.ownerId === user.sub),
    map((event) => ({ data: event })),
  );
}
```

## Жизненный цикл запроса

Самый частый вопрос по Nest. Порядок:

```mermaid
flowchart TB
    R["Входящий запрос"] --> MW["Middleware (глобальные → модульные)"]
    MW --> G["Guards (глобальные → контроллера → маршрута)"]
    G --> IB["Interceptors: до handler (глобальные → контроллера → маршрута)"]
    IB --> P["Pipes (глобальные → контроллера → маршрута → параметра)"]
    P --> H["Handler контроллера → сервис"]
    H --> IA["Interceptors: после handler (в обратном порядке)"]
    IA --> RES["Ответ"]
    G -. исключение .-> F["Exception filters (маршрута → контроллера → глобальные)"]
    P -. исключение .-> F
    H -. исключение .-> F
    IB -. исключение .-> F
    F --> RES
```

Запомни фразу: **Middleware → Guards → Interceptors → Pipes → Handler → Interceptors → Filters (при ошибке)**.

| Этап        | Видит                                        | Отвечает на вопрос                               |
| ----------- | -------------------------------------------- | ------------------------------------------------ |
| Middleware  | `req`, `res`, `next` (как Express)           | что сделать с сырым запросом до роутинга Nest    |
| Guard       | `ExecutionContext` (знает handler и класс)   | пускать ли запрос дальше (true/false/исключение) |
| Interceptor | контекст + `CallHandler` (Observable ответа) | что сделать до и после handler                   |
| Pipe        | одно значение аргумента + метаданные         | преобразовать и провалидировать вход             |
| Filter      | исключение + `ArgumentsHost`                 | как превратить ошибку в ответ                    |

Порядок внутри уровня: глобальные → уровня контроллера → уровня метода. Фильтры — наоборот: сначала самый близкий к маршруту; если он поймал ошибку, глобальный уже не вызывается.

## Guards

Guard реализует `CanActivate` и решает, обрабатывать ли запрос. В отличие от middleware, он знает, **какой** handler будет вызван (`ExecutionContext.getHandler()`, `getClass()`), а значит, может читать метаданные декораторов.

Связка «кастомный декоратор + Reflector + глобальный guard» — каноничный способ сделать авторизацию. В MiniCloud:

```ts
// auth.decorators.ts — декораторы только вешают метаданные
export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): JwtPayload =>
    ctx.switchToHttp().getRequest<{ user: JwtPayload }>().user,
);
```

```ts
// jwt-auth.guard.ts — «кто ты»
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    // getAllAndOverride: метаданные метода перекрывают метаданные класса
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: JwtPayload }>();
    const token = this.extractToken(request /* ... */);
    if (!token) throw new UnauthorizedException('Missing access token');

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token, { secret: config.jwt.accessSecret });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    if (payload.type !== 'access') throw new UnauthorizedException('Not an access token');
    request.user = payload;
    return true;
  }
}
```

```ts
// roles.guard.ts — «можно ли тебе»
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles?.length) return true;
    const user = context.switchToHttp().getRequest<{ user?: JwtPayload }>().user;
    if (user && roles.includes(user.role)) return true;
    throw new ForbiddenException(`Requires role: ${roles.join(' or ')}`);
  }
}
```

```ts
// app.module.ts — глобальные guards через APP_GUARD; порядок регистрации = порядок выполнения
providers: [
  { provide: APP_GUARD, useClass: JwtAuthGuard },
  { provide: APP_GUARD, useClass: RolesGuard },
],
```

Использование:

```ts
@Public()
@Controller('auth')
export class AuthController {}
@Roles('support')
@Controller('support')
export class SupportController {}
```

::: tip Почему APP_GUARD, а не app.useGlobalGuards()
`app.useGlobalGuards(new JwtAuthGuard(...))` создаётся вне DI — зависимости (Reflector, JwtService) придётся передать руками. `APP_GUARD` в модуле регистрирует guard как провайдер, и Nest внедрит зависимости сам. То же для `APP_PIPE`, `APP_INTERCEPTOR`, `APP_FILTER`.
:::

Подход «всё закрыто по умолчанию, `@Public()` открывает» безопаснее обратного: забытый декоратор даёт 401, а не дыру.

Nest 10+ предлагает ещё `Reflector.createDecorator<string[]>()` — типобезопасная альтернатива `SetMetadata`:

```ts
export const Roles = Reflector.createDecorator<UserRole[]>();
// в guard: this.reflector.get(Roles, context.getHandler())
```

`ExecutionContext` абстрагирует транспорт: `switchToHttp()`, `switchToRpc()`, `switchToWs()`, `getType()` — один guard может работать для HTTP и микросервисов.

## Pipes

Pipe получает значение аргумента до handler и делает одно из двух: **трансформирует** (строка `"2"` → число 2) или **валидирует** (бросает `BadRequestException`).

Встроенные: `ValidationPipe`, `ParseIntPipe`, `ParseUUIDPipe`, `ParseBoolPipe`, `ParseArrayPipe`, `ParseEnumPipe`, `DefaultValuePipe`, `ParseFilePipe`.

```ts
@Get(':id')
get(@Param('id', ParseUUIDPipe) id: string) {} // не UUID → 400 до похода в БД

@Get()
list(@Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {}
```

### ValidationPipe + class-validator + class-transformer

```ts
app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true, // вырезать свойства без декораторов валидации
    forbidNonWhitelisted: true, // вместо вырезания — 400 с перечнем лишних полей
    transform: true, // plain object → экземпляр DTO, применить @Type и значения по умолчанию
  }),
);
```

```ts
export class PageQueryDto implements PageQuery {
  @IsOptional()
  @Type(() => Number) // query-параметры всегда строки: "2" → 2 до валидации
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

export class ServerSearchDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(255) q?: string;
  @IsOptional() @IsIn(SERVER_STATUSES) status?: ServerStatus;
}
```

Как это работает: `class-transformer` (`plainToInstance`) превращает JSON в экземпляр класса, `class-validator` (`validate`) проверяет декораторы, при ошибках pipe бросает `BadRequestException` с массивом сообщений.

Полезное: `@ValidateNested()` + `@Type(() => AddressDto)` для вложенных объектов, `@IsOptional()`, `@ValidateIf()`, группы валидации, `transformOptions: { enableImplicitConversion: true }` (конвертировать по типам TS без `@Type` — удобно, но магия), `PartialType/PickType/OmitType` из `@nestjs/swagger` (или `@nestjs/mapped-types`) для DTO обновления.

::: warning

- Без `transform: true` в handler приходит plain object: значения по умолчанию и `@Type` не применятся, а `instanceof Dto` — false.
- DTO должны быть **классами**, не интерфейсами: интерфейсы стираются при компиляции, валидировать нечего.
- `whitelist` срезает поля **без декораторов** — свойство без единого декоратора class-validator молча исчезнет.
  :::

Свой pipe:

```ts
@Injectable()
export class ParsePlanIdPipe implements PipeTransform<string, string> {
  transform(value: string, _meta: ArgumentMetadata): string {
    if (!/^[a-z]+$/.test(value)) throw new BadRequestException('Invalid plan id');
    return value;
  }
}
```

Альтернатива class-validator — zod-схемы со своим `ZodValidationPipe` (как в react-hook-form консоли поддержки, только на бэке).

## Interceptors

Interceptor оборачивает выполнение handler (паттерн AOP — аспектно-ориентированное программирование): код до, код после, подмена результата, обработка ошибок. Работает через RxJS: `next.handle()` возвращает `Observable` ответа.

```ts
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    const started = Date.now();
    return next
      .handle()
      .pipe(tap(() => this.logger.log(`${req.method} ${req.url} ${Date.now() - started}ms`)));
  }
}

// маппинг ответа в конверт
@Injectable()
export class WrapInterceptor<T> implements NestInterceptor<T, { data: T }> {
  intercept(_ctx: ExecutionContext, next: CallHandler<T>): Observable<{ data: T }> {
    return next.handle().pipe(map((data) => ({ data })));
  }
}

// таймаут
@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      timeout(5000),
      catchError((err) =>
        throwError(() => (err instanceof TimeoutError ? new RequestTimeoutException() : err)),
      ),
    );
  }
}
```

Кэш: если ответ есть в кэше — вернуть `of(cached)` и вообще не вызывать `next.handle()` (так устроен `CacheInterceptor` из `@nestjs/cache-manager`). Ещё примеры: `ClassSerializerInterceptor` (применяет `@Exclude`/`@Expose` из class-transformer к ответу), метрики, трассировка, транзакция на запрос.

Подключение: `@UseInterceptors(LoggingInterceptor)` на методе/классе, `app.useGlobalInterceptors()` или `{ provide: APP_INTERCEPTOR, useClass: ... }`.

## Exception filters

Встроенный глобальный фильтр превращает `HttpException` в JSON `{ statusCode, message, error }`, а всё остальное — в 500. Свой фильтр нужен для единого формата ошибок, логирования и маппинга доменных ошибок в HTTP.

```ts
@Catch() // без аргументов — ловит всё; @Catch(QueryFailedError) — только этот тип
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const body: ApiError = {
      ...this.describe(exception),
      path: request.url,
      timestamp: new Date().toISOString(),
    };
    if (body.statusCode >= 500) {
      this.logger.error(exception instanceof Error ? exception.stack : exception);
    }
    response.status(body.statusCode).json(body);
  }

  private describe(exception: unknown) {
    // доменная ошибка машины состояний → 409
    if (exception instanceof InvalidStatusTransitionError) {
      return { statusCode: 409, error: 'Conflict', message: exception.message };
    }
    if (exception instanceof HttpException) {
      // ValidationPipe кладёт в message массив → 400 с details
      /* ... */
    }
    return { statusCode: 500, error: 'Internal Server Error', message: 'Something went wrong' };
  }
}
```

Хорошая практика: доменный слой бросает **доменные** ошибки (`InvalidStatusTransitionError` из `@minicloud/contracts` ничего не знает про HTTP), а фильтр переводит их в коды. Сервис тогда можно переиспользовать в воркере, где HTTP нет.

::: warning
`app.useGlobalFilters(new AllExceptionsFilter())` — вне DI (в MiniCloud фильтру зависимости не нужны, так что ок). Если фильтру нужен сервис — `{ provide: APP_FILTER, useClass: AllExceptionsFilter }`. И помни: фильтр с `@Catch()` ловит **всё**, включая баги, — обязательно логируй 5xx, иначе ошибки исчезнут молча.
:::

## Middleware vs Guard vs Interceptor vs Pipe vs Filter

| Механизм    | Знает handler? | Типичные задачи                                                             | Пример                                         |
| ----------- | -------------- | --------------------------------------------------------------------------- | ---------------------------------------------- |
| Middleware  | нет            | логирование сырого запроса, request id, cookie-parser, helmet, CORS, сжатие | `app.use(helmet())`                            |
| Guard       | да             | аутентификация, авторизация, feature flags, rate limit                      | `JwtAuthGuard`, `RolesGuard`, `ThrottlerGuard` |
| Interceptor | да             | логирование времени, маппинг ответа, кэш, таймаут, метрики                  | `ClassSerializerInterceptor`                   |
| Pipe        | да (аргумент)  | валидация и преобразование входа                                            | `ValidationPipe`, `ParseUUIDPipe`              |
| Filter      | да             | формат ошибок, маппинг доменных исключений                                  | `AllExceptionsFilter`                          |

Middleware в Nest:

```ts
@Module({})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
```

## Lifecycle hooks

| Хук                                 | Когда                                                             |
| ----------------------------------- | ----------------------------------------------------------------- |
| `onModuleInit()`                    | после разрешения зависимостей модуля                              |
| `onApplicationBootstrap()`          | после инициализации **всех** модулей, до начала приёма соединений |
| `onModuleDestroy()`                 | при получении сигнала завершения / `app.close()`                  |
| `beforeApplicationShutdown(signal)` | после того, как все `onModuleDestroy` завершились                 |
| `onApplicationShutdown(signal)`     | после закрытия соединений (`app.close()` завершился)              |

Все могут быть `async` — Nest дождётся промиса. Хуки shutdown вызываются на сигналы ОС только после `app.enableShutdownHooks()` (по умолчанию выключено: слушатели сигналов стоят ресурсов).

```ts
// api: RabbitService
async onModuleInit() {
  await this.connect(STARTUP_ATTEMPTS); // connectWithRetry + createConfirmChannel + топология + reconnect на close
}
async onModuleDestroy() {
  this.shuttingDown = true; // чтобы close соединения не запустил переподключение
  clearTimeout(this.reconnectTimer);
  this.statusEvents$.complete();
  await this.connection?.close().catch(() => undefined);
}
```

```ts
// worker: consumer стартует в onApplicationBootstrap, когда RabbitService.onModuleInit
// уже объявил топологию; onChannel повторяет подписку после каждого переподключения
@Injectable()
export class ServerCommandConsumer implements OnApplicationBootstrap {
  async onApplicationBootstrap(): Promise<void> {
    await this.rabbit.onChannel(async (channel) => {
      await channel.consume(QUEUES.serverCommands, (msg) => {
        if (msg) this.onMessage(msg, channel).catch((e) => this.logger.warn(String(e)));
      });
    });
  }
}
```

## Конфигурация

**@nestjs/config**: `ConfigModule.forRoot({ isGlobal: true, validationSchema })` читает `.env`, даёт `ConfigService.get('DB_HOST')`, поддерживает namespaces (`registerAs('db', () => ({...}))`) и валидацию (Joi или функция `validate` с class-validator).

**Свой `config.ts`** (как в MiniCloud): типизированный объект из `process.env` с дефолтами, импортируется напрямую.

| Что                                     | @nestjs/config                    | Свой config.ts            |
| --------------------------------------- | --------------------------------- | ------------------------- |
| Доступ                                  | через DI (`ConfigService`)        | обычный импорт            |
| Вне DI (data source CLI миграций, seed) | неудобно                          | тривиально                |
| Подмена в тестах                        | `overrideProvider(ConfigService)` | env-переменные до импорта |
| Валидация на старте                     | встроена                          | пишешь сам                |
| Типизация                               | `ConfigService<EnvVars, true>`    | из коробки                |

В MiniCloud выбран свой `config.ts`, потому что тот же конфиг нужен data source TypeORM для CLI миграций и seed-скрипта, которые живут вне Nest-контейнера. Что бы улучшил: падать на старте при невалидных/дефолтных секретах в production (например, zod-схемой).

## Версионирование и глобальный префикс

```ts
app.setGlobalPrefix('api');
app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' }); // → /api/v1/servers

@Controller({ path: 'servers', version: '2' })        // v2 рядом с v1
@Controller({ path: 'health', version: VERSION_NEUTRAL }) // → /api/health
@Version('2') @Get() listV2() {}                       // версия на уровне метода
```

Типы версионирования: `URI`, `HEADER` (`header: 'X-API-Version'`), `MEDIA_TYPE` (`Accept: application/json;v=2`), `CUSTOM` (функция-экстрактор). `setGlobalPrefix('api', { exclude: ['metrics'] })` — исключения из префикса.

## Swagger

```ts
const document = SwaggerModule.createDocument(
  app,
  new DocumentBuilder().setTitle('MiniCloud API').setVersion('1').addBearerAuth().build(),
);
SwaggerModule.setup('api/docs', app, document);
```

Декораторы: `@ApiTags`, `@ApiBearerAuth`, `@ApiOkResponse({ type })`, `@ApiAcceptedResponse`, `@ApiHeader`, `@ApiProperty({ enum, nullable })`, `@ApiQuery`.

**CLI-плагин** (`nest-cli.json` → `compilerOptions.plugins: [{ name: '@nestjs/swagger', options: { introspectComments: true } }]`) на этапе компиляции анализирует TypeScript-типы свойств DTO и JSDoc-комментарии и сам добавляет `@ApiProperty` с типом, обязательностью, описанием и `@example`. Руками остаётся только то, что из типов не вывести: enum из union-типа, nullable, массивы вложенных DTO.

## TypeORM в Nest

```ts
// корень: подключение
@Module({ imports: [TypeOrmModule.forRoot(typeormOptions)] })
export class AppModule {}

// фичемодуль: регистрирует Repository<ServerEntity> в DI этого модуля
@Module({ imports: [TypeOrmModule.forFeature([ServerEntity, ServerEventEntity])] })
export class ServersModule {}

// сервис
constructor(
  @InjectRepository(ServerEntity) private readonly servers: Repository<ServerEntity>,
  private readonly dataSource: DataSource, // глобально доступен после forRoot
) {}
```

`forRootAsync({ useFactory: (cfg: ConfigService) => ({...}), inject: [ConfigService] })` — если опции зависят от DI. Под капотом токен репозитория — `getRepositoryToken(ServerEntity)`; его же используют в тестах для подмены.

Транзакции — через `DataSource.transaction` (менеджер внутри колбэка — единственный, через кого надо работать, чтобы попасть в транзакцию):

```ts
server = await this.dataSource.transaction(async (manager) => {
  const created = await manager.save(
    manager.create(ServerEntity, { ownerId, status: 'pending' /* ... */ }),
  );
  await manager.save(
    manager.create(ServerEventEntity, { serverId: created.id, toStatus: 'pending' /* ... */ }),
  );
  return created;
});
```

Альтернативы: `QueryRunner` (ручные `startTransaction/commitTransaction/rollbackTransaction` — нужен `release()` в `finally`), декоратор `@Transactional()` из `typeorm-transactional` (на `AsyncLocalStorage`). Подробнее — в [TypeORM](/data/typeorm) и [Транзакции](/data/transactions).

::: warning
`synchronize: true` в production — путь к потере данных: TypeORM сам меняет схему при старте. Только миграции (в MiniCloud `synchronize: false` и в api, и в worker, схемой владеет api).
:::

## Standalone application

`NestFactory.createApplicationContext(Module)` создаёт DI-контейнер **без HTTP-сервера**: модули, провайдеры и lifecycle-хуки работают, но порт никто не слушает. Подходит для воркеров очередей, cron-задач, CLI-скриптов, миграций данных.

```ts
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  Logger.log('Worker started', 'Bootstrap');
}
```

Достать провайдер: `app.get(ServersService)`; `app.select(SomeModule).get(...)` — из конкретного модуля.

## Microservices-модуль и почему в MiniCloud amqplib

`@nestjs/microservices` даёт транспорты (TCP, Redis, NATS, MQTT, RabbitMQ, Kafka, gRPC) и паттерны:

- `@MessagePattern('cmd')` — request-response (RPC поверх брокера);
- `@EventPattern('event')` — fire-and-forget события;
- `ClientProxy.send()/emit()` — отправка.

```ts
// так могло бы быть
@Controller()
export class CommandsController {
  @EventPattern('server.provision')
  handle(@Payload() cmd: ServerCommandMessage, @Ctx() ctx: RmqContext) {
    const channel = ctx.getChannelRef();
    channel.ack(ctx.getMessage());
  }
}
```

Почему в MiniCloud **не** так ([ADR-0002](https://github.com/ScobarDen/minicloud/blob/main/docs/adr/0002-rabbitmq-topology-with-amqplib.md)): RMQ-транспорт Nest объявляет одну очередь на микросервис и прячет exchanges; отложенные ретраи через TTL-очередь, dead-letter exchange, ручной контроль ack/nack и fanout-события в эксклюзивные очереди каждого инстанса api на нём делаются обходными путями. Голый `amqplib` — больше кода, зато видна и управляема вся топология. Для большого проекта есть middle ground — `@golevelup/nestjs-rabbitmq`.

## Тестирование

```ts
describe('ServersService', () => {
  const serversRepo = { findOneBy: jest.fn(), findOneByOrFail: jest.fn(), findAndCount: jest.fn() };
  const manager = {
    create: jest.fn((_e, data) => ({ ...data })),
    save: jest.fn(),
    update: jest.fn(),
  };
  const dataSource = { transaction: jest.fn((work) => work(manager)) };
  const rabbit = { publishCommand: jest.fn(), publishStatus: jest.fn() };
  let service: ServersService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        ServersService,
        { provide: getRepositoryToken(ServerEntity), useValue: serversRepo },
        { provide: getRepositoryToken(ServerEventEntity), useValue: {} },
        { provide: DataSource, useValue: dataSource },
        { provide: RabbitService, useValue: rabbit },
        { provide: PlansService, useValue: { getById: jest.fn() } },
      ],
    }).compile();
    service = moduleRef.get(ServersService);
  });

  it("hides another customer's server behind 404", async () => {
    serversRepo.findOneBy.mockResolvedValue({ id: 's1', ownerId: 'someone-else' });
    await expect(service.getVisible(customer, 's1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
```

Подмена в уже собранном модуле: `.overrideProvider(RabbitService).useValue(mock)`, `.overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })`, `.overridePipe()`, `.overrideInterceptor()`, `.overrideFilter()`, `.overrideModule()`.

**e2e с supertest** — поднять настоящее Nest-приложение с той же HTTP-настройкой, что в проде:

```ts
const moduleRef = await Test.createTestingModule({
  imports: [JwtModule.register({ global: true })],
  controllers: [HealthController, PlansController, AuthController, ServersController],
  providers: [
    { provide: ServersService, useValue: serversService },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    /* ... моки DataSource, RabbitService ... */
  ],
}).compile();

app = moduleRef.createNestApplication();
configureApp(app); // тот же префикс, версии, ValidationPipe, фильтр
await app.init();

await request(app.getHttpServer())
  .post('/api/v1/servers')
  .set('Authorization', `Bearer ${customerToken}`)
  .set('Idempotency-Key', 'order-42')
  .send({ name: 'web-1', planId: 'nano' })
  .expect(202);
```

Вынести общую настройку в `configureApp(app)` — важный приём: иначе e2e тестирует не то приложение, что в проде. Подробнее — в [Тестирование](/basics/testing).

## Express vs Fastify адаптер

| Что                   | `@nestjs/platform-express` (по умолчанию) | `@nestjs/platform-fastify`                                            |
| --------------------- | ----------------------------------------- | --------------------------------------------------------------------- |
| Производительность    | ниже                                      | заметно выше на простых эндпоинтах (схемы, быстрый роутер)            |
| Экосистема middleware | огромная (passport, multer, helmet)       | свои плагины, Express-middleware — через `@fastify/express`           |
| Типы `@Req()/@Res()`  | Express `Request/Response`                | `FastifyRequest/FastifyReply`                                         |
| Когда                 | по умолчанию, совместимость               | высокий RPS, когда профилирование показало, что упираемся в HTTP-слой |

```ts
const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());
await app.listen(3000, '0.0.0.0'); // Fastify по умолчанию слушает только localhost — в Docker нужен 0.0.0.0
```

Код, который не трогает `@Req()/@Res()` напрямую, переносится без изменений — плюс абстракции Nest. MiniCloud на Express (`@nestjs/platform-express`), и в `AllExceptionsFilter`/`HealthController` используются типы Express.

## CQRS-модуль кратко

`@nestjs/cqrs` — разделение команд (изменяют состояние) и запросов (читают): `CommandBus` + `@CommandHandler`, `QueryBus` + `@QueryHandler`, `EventBus` + `@EventsHandler`, саги (sagas) на RxJS для реакций на события.

```ts
export class StopServerCommand {
  constructor(
    readonly userId: string,
    readonly serverId: string,
  ) {}
}

@CommandHandler(StopServerCommand)
export class StopServerHandler implements ICommandHandler<StopServerCommand> {
  async execute(cmd: StopServerCommand) {
    /* ... */
  }
}

// в контроллере
await this.commandBus.execute(new StopServerCommand(user.sub, id));
```

Когда оправдан: сложный домен, разные модели для чтения и записи, event sourcing. Для CRUD-сервиса — лишняя церемония. Подробнее — в [Архитектура](/basics/architecture).

## В MiniCloud

- [app.module.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/app.module.ts) — корневой модуль: `TypeOrmModule.forRoot`, фичемодули, два `APP_GUARD` (порядок регистрации = порядок выполнения: сначала JWT, потом роли).
- [configure-app.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/configure-app.ts) — глобальный префикс, URI-версионирование, `ValidationPipe` (whitelist/forbidNonWhitelisted/transform), `AllExceptionsFilter`, CORS, Swagger. Общий для `main.ts` и e2e.
- [common/auth/](https://github.com/ScobarDen/minicloud/tree/main/apps/api/src/common/auth) — `@Public`, `@Roles`, `@AllowQueryToken` через `SetMetadata`, `@CurrentUser` через `createParamDecorator`; `JwtAuthGuard` и `RolesGuard` читают метаданные через `Reflector.getAllAndOverride`.
- [auth.module.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/auth/auth.module.ts) — `JwtModule.register({ global: true })` без секрета: разные секреты для access/refresh передаются при вызове; глобальный, чтобы `APP_GUARD` мог внедрить `JwtService`.
- [messaging.module.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/messaging/messaging.module.ts) — `@Global()` модуль с одним RabbitMQ-подключением; [rabbit.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/messaging/rabbit.service.ts) — `OnModuleInit`/`OnModuleDestroy`, RxJS `Subject` для SSE.
- [servers.controller.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.controller.ts) — `@Sse`, `@HttpCode(ACCEPTED)`, `@Headers('idempotency-key')`, `ParseUUIDPipe`, Swagger-декораторы; [servers.module.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.module.ts) — `forFeature` и `exports: [ServersService]` для поддержки.
- [servers.service.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.ts) — `@InjectRepository`, `DataSource.transaction`, compare-and-set `UPDATE ... WHERE status = from`.
- [all-exceptions.filter.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/all-exceptions.filter.ts) — `@Catch()` всего, маппинг доменной ошибки в 409.
- [health.controller.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/health/health.controller.ts) — `VERSION_NEUTRAL`, `@Res({ passthrough: true })` для динамического 200/503.
- [nest-cli.json](https://github.com/ScobarDen/minicloud/blob/main/apps/api/nest-cli.json) — Swagger CLI-плагин с `introspectComments`.
- [apps/worker/src/main.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/main.ts) — `createApplicationContext` без HTTP; [worker.module.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/worker.module.ts) — свой `TypeOrmModule.forRoot` с `synchronize: false`; [server-command.consumer.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/worker/src/provisioning/server-command.consumer.ts) — старт чтения очереди в `onApplicationBootstrap`.
- Тесты: [servers.service.spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/servers/servers.service.spec.ts), [auth.service.spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/auth/auth.service.spec.ts) (`Test.createTestingModule`, `getRepositoryToken`, моки), [app.e2e-spec.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/test/app.e2e-spec.ts) (supertest + `configureApp`).

Чего нет: interceptors, middleware, `@nestjs/config`, request scope, CQRS, Fastify. Что бы добавил: `LoggingInterceptor` с request id (через `nestjs-cls`) и метриками, `ThrottlerGuard` на `/auth`, `@nestjs/terminus` для health-check. А вот `ClassSerializerInterceptor` не нужен: мапперы `toServer`/`toUser` в [mappers.ts](https://github.com/ScobarDen/minicloud/blob/main/apps/api/src/common/mappers.ts) решают ту же задачу явно.

::: tip Как рассказать на собесе
«У нас все маршруты закрыты по умолчанию глобальным JwtAuthGuard через APP_GUARD, а `@Public()` и `@Roles()` — это просто SetMetadata, которые guard читает Reflector'ом. Вход валидирует глобальный ValidationPipe с whitelist, все ошибки проходят через один фильтр в единый формат, и доменная ошибка машины состояний превращается в 409. Воркер — тот же Nest, но createApplicationContext без HTTP».
:::

## Вопросы на собеседовании

::: details Расскажи жизненный цикл запроса в Nest.
Middleware → Guards → Interceptors (до) → Pipes → Handler → Interceptors (после) → ответ. Если где-то брошено исключение — оно уходит в exception filters, сначала ближайший к маршруту, затем глобальный. Внутри каждого уровня порядок: глобальные, контроллера, метода.
:::

::: details Чем guard отличается от middleware?
Middleware выполняется до роутинга Nest и не знает, какой handler будет вызван. Guard получает `ExecutionContext` с handler и классом, поэтому может читать метаданные декораторов (`@Roles`, `@Public`) — для авторизации это то, что нужно. Middleware — для сырого запроса: request id, helmet, cookie-parser.
:::

::: details Как сделать авторизацию по ролям?
Декоратор `@Roles(...)` через `SetMetadata` (или `Reflector.createDecorator`), guard с `Reflector.getAllAndOverride(ROLES_KEY, [handler, class])`, который сравнивает с ролью из `request.user`. Регистрация глобально через `APP_GUARD` после guard аутентификации. Ровно так в MiniCloud.
:::

::: details Что делают whitelist, forbidNonWhitelisted и transform в ValidationPipe?
`whitelist` вырезает свойства без декораторов валидации (защита от mass assignment). `forbidNonWhitelisted` вместо вырезания отвечает 400. `transform` превращает plain object в экземпляр DTO, применяет `@Type` и значения по умолчанию, конвертирует примитивы в параметрах.
:::

::: details Как устроен DI в Nest?
Контейнер создаёт провайдеры по токенам: для классов токен — сам класс, типы параметров конструктора берутся из метаданных `emitDecoratorMetadata`. Для значений и интерфейсов нужен свой токен и `@Inject`. Видимость ограничена модулем: провайдер доступен снаружи, только если его экспортировали, а модуль импортировали.
:::

::: details useClass, useValue, useFactory, useExisting — когда что?
useClass — создать класс (можно подменить реализацию). useValue — готовое значение: конфиг, мок. useFactory — создать с логикой и зависимостями (`inject`), можно async — например, подключение к брокеру. useExisting — алиас на уже существующий провайдер.
:::

::: details Какие есть scopes и в чём проблема REQUEST?
DEFAULT — синглтон, REQUEST — инстанс на запрос, TRANSIENT — на каждого потребителя. REQUEST всплывает вверх по цепочке зависимостей, и весь граф пересоздаётся на каждый запрос — это медленно. Для контекста запроса лучше AsyncLocalStorage.
:::

::: details Как решить циклическую зависимость?
Сначала — пересмотреть дизайн: вынести общее в третий провайдер или заменить прямой вызов событием. Если нельзя — `forwardRef(() => X)` и в `@Inject`, и в `imports` модуля.
:::

::: details Что такое динамический модуль и forRoot/forFeature?
Модуль, который возвращает конфигурацию из статического метода. `forRoot` — глобальная настройка один раз (подключение к БД), `forFeature` — что нужно конкретному модулю (репозитории сущностей), `register` — конфигурация на каждый импорт.
:::

::: details Для чего interceptors?
Логика вокруг handler: логирование и замер времени, маппинг ответа в конверт, кэш (вернуть результат без вызова handler), таймауты, обработка ошибок, метрики. Работают через RxJS: `next.handle().pipe(...)`.
:::

::: details Как сделать единый формат ошибок?
Глобальный exception filter с `@Catch()`, который превращает `HttpException`, ошибки валидации, доменные ошибки и неизвестные исключения в одну структуру, логирует 5xx и не отдаёт стек наружу. В MiniCloud это `AllExceptionsFilter` с типом `ApiError` из contracts.
:::

::: details Какие lifecycle hooks знаешь и зачем enableShutdownHooks?
`onModuleInit`, `onApplicationBootstrap`, `onModuleDestroy`, `beforeApplicationShutdown`, `onApplicationShutdown`. Shutdown-хуки по сигналам ОС вызываются только после `app.enableShutdownHooks()` — тогда на SIGTERM Nest корректно закроет соединения с БД и брокером.
:::

::: details Чем onModuleInit отличается от onApplicationBootstrap?
`onModuleInit` — когда модуль инициализирован, порядок между модулями зависит от графа. `onApplicationBootstrap` — когда инициализированы все модули. В worker MiniCloud RabbitService объявляет топологию в `onModuleInit`, а consumer начинает чтение в `onApplicationBootstrap`, чтобы очередь гарантированно существовала.
:::

::: details Как работать с транзакциями TypeORM в Nest?
Внедрить `DataSource` и вызвать `dataSource.transaction(async (manager) => ...)`, работая только через `manager`. Альтернативы — `QueryRunner` вручную или `@Transactional` на AsyncLocalStorage. Публикацию в брокер делать после коммита (или через outbox).
:::

::: details Как тестировать сервис и контроллер?
Unit: `Test.createTestingModule` с провайдерами-моками через `useValue` и `getRepositoryToken`. e2e: собрать приложение, применить ту же конфигурацию, что в проде, и бить по нему supertest'ом; подменять внешние зависимости через `overrideProvider`/`overrideGuard`.
:::

::: details Что такое standalone application?
`NestFactory.createApplicationContext` — DI и lifecycle без HTTP-сервера. Для воркеров, cron, CLI. В MiniCloud так запущен worker очереди.
:::

::: details Почему в MiniCloud не @nestjs/microservices?
RMQ-транспорт прячет exchanges и объявляет одну очередь на сервис; отложенные ретраи через TTL-очередь, DLX, ручной ack/nack и fanout-события на каждый инстанс api на нём делаются костылями. Решение зафиксировано в ADR-0002: amqplib напрямую, больше кода, но вся топология видна.
:::

::: details Express или Fastify?
Express — по умолчанию, огромная экосистема. Fastify быстрее за счёт схем сериализации и роутера, но часть Express-middleware не работает. Переходить, когда профилирование показало узкое место в HTTP-слое, а не в БД.
:::

::: details Как Nest генерирует Swagger?
`SwaggerModule.createDocument` собирает спецификацию из метаданных контроллеров и декораторов `@Api*`. CLI-плагин на этапе компиляции добавляет `@ApiProperty` по типам TS и JSDoc, так что вручную описывают только enum, nullable и особые случаи.
:::

::: details Зачем APP_GUARD, если есть app.useGlobalGuards?
`useGlobalGuards` принимает готовый инстанс, созданный вне DI, — зависимости придётся передавать вручную, и модуль про guard не знает. `APP_GUARD` регистрирует guard как провайдер модуля, и Nest сам внедрит Reflector, JwtService и всё остальное.
:::

## Шпаргалка

- Модуль: `imports`, `providers`, `controllers`, `exports`; провайдеры инкапсулированы; `@Global` — для инфраструктуры.
- `forRoot` — один раз, `forFeature` — в фичемодуле, `register` — на импорт, `*Async` — с DI.
- Провайдеры: `useClass`, `useValue`, `useFactory` (+`inject`), `useExisting`; токен + `@Inject`.
- Scopes: DEFAULT, REQUEST (всплывает вверх, дорого), TRANSIENT.
- Цикл: `forwardRef`, но лучше переделать дизайн.
- **Middleware → Guards → Interceptors → Pipes → Handler → Interceptors → Filters.**
- Guard = `CanActivate` + `Reflector.getAllAndOverride`; глобально — `APP_GUARD`.
- `ValidationPipe({ whitelist, forbidNonWhitelisted, transform })`; DTO — классы; `@Type(() => Number)` для query.
- Interceptor: `next.handle().pipe(tap/map/timeout/catchError)`.
- Filter: `@Catch()` + `ArgumentsHost`; доменные ошибки → HTTP-коды.
- Hooks: `onModuleInit` → `onApplicationBootstrap` → … → `onModuleDestroy` → `beforeApplicationShutdown` → `onApplicationShutdown`; нужен `enableShutdownHooks()`.
- `setGlobalPrefix('api')` + `enableVersioning({ type: URI })`; `VERSION_NEUTRAL`.
- Swagger: `DocumentBuilder` + CLI-плагин.
- TypeORM: `forRoot` / `forFeature` / `@InjectRepository` / `dataSource.transaction`.
- Worker: `createApplicationContext` без HTTP.
- Тесты: `Test.createTestingModule`, `overrideProvider`, supertest + общий `configureApp`.

## Почитать

- [NestJS: Documentation](https://docs.nestjs.com/)
- [NestJS: Request lifecycle](https://docs.nestjs.com/faq/request-lifecycle)
- [NestJS: Guards](https://docs.nestjs.com/guards)
- [NestJS: Custom providers](https://docs.nestjs.com/fundamentals/custom-providers)
- [NestJS: Testing](https://docs.nestjs.com/fundamentals/testing)
- [NestJS: Lifecycle events](https://docs.nestjs.com/fundamentals/lifecycle-events)
