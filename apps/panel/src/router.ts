// Vue Router: URL -> view. Глобальный guard beforeEach отправляет анонимных
// пользователей на /login и запоминает, куда они хотели попасть. Он проверяет
// только наличие токена; действителен ли токен, решает api (401 -> refresh).
import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from './stores/auth';
import ServersView from './views/ServersView.vue';

export const router = createRouter({
  // HTML5 history (/servers/42, без #); для таких путей nginx отдаёт index.html.
  history: createWebHistory(),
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
