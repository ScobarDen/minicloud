import { defineConfig } from 'vitepress';
import { withMermaid } from 'vitepress-plugin-mermaid';

const repo = 'https://github.com/ScobarDen/minicloud';

export default withMermaid(
  defineConfig({
    lang: 'ru-RU',
    // GitHub Pages отдаёт сайт проекта из подпапки /minicloud/; локально — корень.
    base: process.env.STUDY_BASE ?? '/',
    vite: {
      optimizeDeps: {
        include: ['mermaid', 'dayjs'],
      },
    },
    title: 'Fullstack-тренажёр',
    description:
      'Подготовка к собеседованию на fullstack TypeScript-разработчика на примере MiniCloud',
    cleanUrls: true,
    lastUpdated: false,
    ignoreDeadLinks: 'localhostLinks',
    markdown: {
      lineNumbers: false,
      container: {
        tipLabel: 'Совет',
        warningLabel: 'Осторожно',
        dangerLabel: 'Опасно',
        infoLabel: 'Инфо',
        detailsLabel: 'Подробнее',
      },
    },
    themeConfig: {
      nav: [
        { text: 'Старт', link: '/guide/start' },
        { text: 'Собеседование', link: '/interview/blitz' },
        { text: 'Код MiniCloud', link: repo },
      ],
      sidebar: [
        {
          text: '0. Старт',
          items: [
            { text: 'Как пользоваться', link: '/guide/start' },
            { text: 'Вакансия → темы', link: '/guide/vacancy-map' },
            { text: 'Легенда: твой проект', link: '/guide/legend' },
          ],
        },
        {
          text: '1. Основы программирования',
          collapsed: false,
          items: [
            { text: 'ООП', link: '/basics/oop' },
            { text: 'SOLID и принципы', link: '/basics/solid' },
            { text: 'Паттерны проектирования', link: '/basics/patterns' },
            { text: 'Архитектура приложений', link: '/basics/architecture' },
            { text: 'Алгоритмы и структуры данных', link: '/basics/algorithms' },
            { text: 'Тестирование', link: '/basics/testing' },
            { text: 'Git и командная работа', link: '/basics/git' },
          ],
        },
        {
          text: '2. Язык: JS и TS',
          collapsed: false,
          items: [
            { text: 'JavaScript: ядро', link: '/lang/javascript' },
            { text: 'Асинхронность и event loop', link: '/lang/async' },
            { text: 'TypeScript: основа', link: '/lang/typescript' },
            { text: 'TypeScript: продвинутые типы', link: '/lang/typescript-advanced' },
          ],
        },
        {
          text: '3. Бэкенд: фундамент',
          collapsed: false,
          items: [
            { text: 'HTTP и сеть', link: '/backend/http' },
            { text: 'Проектирование API', link: '/backend/api-design' },
            { text: 'Аутентификация и безопасность', link: '/backend/auth-security' },
            { text: 'Node.js изнутри', link: '/backend/node' },
            { text: 'NestJS', link: '/backend/nestjs' },
          ],
        },
        {
          text: '4. Данные',
          collapsed: false,
          items: [
            { text: 'SQL и реляционная модель', link: '/data/sql' },
            { text: 'Индексы и производительность', link: '/data/indexes' },
            { text: 'Транзакции и изоляция', link: '/data/transactions' },
            { text: 'MySQL на практике', link: '/data/mysql' },
            { text: 'TypeORM', link: '/data/typeorm' },
          ],
        },
        {
          text: '5. Очереди и брокеры',
          collapsed: false,
          items: [
            { text: 'Зачем очереди', link: '/messaging/queues' },
            { text: 'RabbitMQ', link: '/messaging/rabbitmq' },
            { text: 'Надёжность: retry, DLQ, outbox', link: '/messaging/reliability' },
          ],
        },
        {
          text: '6. Нагрузка и масштаб',
          collapsed: false,
          items: [
            { text: 'Масштабирование', link: '/scale/scaling' },
            { text: 'Кэширование', link: '/scale/caching' },
            { text: 'Наблюдаемость', link: '/scale/observability' },
            { text: 'System design: подход', link: '/scale/system-design' },
          ],
        },
        {
          text: '7. Фронтенд',
          collapsed: false,
          items: [
            { text: 'Браузер и веб-платформа', link: '/frontend/browser' },
            { text: 'HTML и CSS', link: '/frontend/html-css' },
            { text: 'React', link: '/frontend/react' },
            { text: 'Vue 3', link: '/frontend/vue' },
            { text: 'Nuxt 3', link: '/frontend/nuxt' },
            { text: 'Состояние и данные на клиенте', link: '/frontend/state-and-data' },
          ],
        },
        {
          text: '8. Docker и доставка',
          collapsed: false,
          items: [
            { text: 'Docker и Dockerfile', link: '/devops/docker' },
            { text: 'docker compose', link: '/devops/compose' },
            { text: 'CI/CD и деплой', link: '/devops/ci-deploy' },
          ],
        },
        {
          text: '9. Собеседование',
          collapsed: false,
          items: [
            { text: 'Блиц: 150 вопросов', link: '/interview/blitz' },
            { text: 'Live-coding', link: '/interview/live-coding' },
            { text: 'System design: облако VPS', link: '/interview/system-design-case' },
            { text: 'Вопросы про проект', link: '/interview/project-questions' },
            { text: 'Что читать дальше', link: '/interview/resources' },
          ],
        },
      ],
      outline: { level: [2, 3], label: 'На странице' },
      search: {
        provider: 'local',
        options: {
          translations: {
            button: { buttonText: 'Поиск', buttonAriaLabel: 'Поиск' },
            modal: {
              noResultsText: 'Ничего не найдено',
              resetButtonTitle: 'Сбросить',
              footer: { selectText: 'выбрать', navigateText: 'навигация', closeText: 'закрыть' },
            },
          },
        },
      },
      socialLinks: [{ icon: 'github', link: repo }],
      docFooter: { prev: 'Назад', next: 'Дальше' },
      darkModeSwitchLabel: 'Тема',
      sidebarMenuLabel: 'Меню',
      returnToTopLabel: 'Наверх',
    },
  }),
);
