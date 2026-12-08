// Vue Router: URL -> view. The global beforeEach guard sends anonymous users
// to /login and remembers where they wanted to go. It only checks that a
// token exists; whether it is still valid is up to the api (401 -> refresh).
import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from './stores/auth';
import ServersView from './views/ServersView.vue';

export const router = createRouter({
  // HTML5 history (/servers/42, no #); nginx falls back to index.html for it.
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
