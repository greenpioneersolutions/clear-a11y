// Correct pattern: every route has meta.title, and an afterEach hook copies it into the title.
import { createRouter, createWebHistory } from 'vue-router';
import UsersView from './views/UsersView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: UsersView, meta: { title: 'Users | Admin' } },
    {
      path: '/settings',
      component: () => import('./views/SettingsView.vue'),
      meta: { title: 'Settings | Admin' },
    },
  ],
});

router.afterEach((to) => {
  document.title = String(to.meta.title ?? 'Admin');
});
