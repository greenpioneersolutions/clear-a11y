// Route table with no hook that sets the title: /catalog keeps a meta.title that nothing applies,
// and /about has no title at all. / sets its own title in its view.
import { createRouter, createWebHistory } from 'vue-router';
import CatalogView from '../views/CatalogView.vue';
import HomeView from '../views/HomeView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: HomeView },
    // Seeded barrier: meta.title is set, but nothing copies it into document.title.
    { path: '/catalog', component: CatalogView, meta: { title: 'Catalog | Sample shop' } },
    // Seeded barrier: no meta.title, and AboutView sets no title.
    { path: '/about', component: () => import('../views/AboutView.vue') },
  ],
});
