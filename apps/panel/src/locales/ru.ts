// Русские сообщения панели. Типизированы как `typeof en`, поэтому у обеих
// локалей всегда одинаковый набор ключей.
import type en from './en';

const ru: typeof en = {
  app: {
    servers: 'Серверы',
    order: 'Заказать сервер',
    logout: 'Выйти',
    language: 'Язык',
  },
  login: {
    title: 'Вход в панель',
    email: 'E-mail',
    password: 'Пароль',
    submit: 'Войти',
    customersOnly: 'Панель для клиентов. Сотрудники поддержки работают в консоли поддержки.',
  },
  servers: {
    title: 'Мои серверы',
    empty: 'Серверов пока нет.',
    name: 'Имя',
    plan: 'Тариф',
    status: 'Статус',
    ip: 'IP',
    created: 'Создан',
    actions: 'Действия',
    prev: 'Назад',
    next: 'Вперёд',
    page: 'Страница {page} из {pages}',
  },
  actions: {
    start: 'Запустить',
    stop: 'Остановить',
    delete: 'Удалить',
    confirmDelete: 'Удалить сервер {name}?',
  },
  order: {
    title: 'Заказ сервера',
    name: 'Имя сервера',
    nameHint: '3-32 символа: строчные латинские буквы, цифры, дефисы',
    plan: 'Тариф',
    perMonth: '{price} в месяц',
    specs: '{cpu} vCPU · {ram} ГБ RAM · {disk} ГБ SSD',
    submit: 'Заказать',
  },
  server: {
    history: 'История статусов',
    when: 'Когда',
    from: 'Из',
    to: 'В',
    actor: 'Кто',
    back: 'К списку',
  },
  status: {
    pending: 'В очереди',
    provisioning: 'Создаётся',
    running: 'Работает',
    failed: 'Ошибка',
    starting: 'Запускается',
    stopping: 'Останавливается',
    stopped: 'Остановлен',
    deleting: 'Удаляется',
    deleted: 'Удалён',
  },
  common: {
    loading: 'Загрузка…',
  },
};

export default ru;
