// Entry point of the customer panel (loaded by index.html). Order matters:
// Pinia before the router, because the router's first navigation runs the
// auth guard, which needs the auth store.
import '@minicloud/ui-tokens/tokens.css';
import './styles/main.scss';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { createAppI18n } from './i18n';
import { router } from './router';

createApp(App).use(createPinia()).use(router).use(createAppI18n()).mount('#app');
