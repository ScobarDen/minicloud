// Точка входа клиентской панели (загружается из index.html). Порядок важен:
// Pinia подключается раньше роутера, потому что первая навигация роутера
// запускает auth guard, которому нужен auth store.
import '@minicloud/ui-tokens/tokens.css';
import './styles/main.scss';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { createAppI18n } from './i18n';
import { router } from './router';

createApp(App).use(createPinia()).use(router).use(createAppI18n()).mount('#app');
