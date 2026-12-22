import { analyzeRouteTitles, insideDirs } from './check.js';
import { routeTitleParts } from './message.js';

/** Runs the check on an in-memory repo. `deps` maps package directories to their dependencies. */
async function run(files: Record<string, string>, deps: Record<string, string[]> = { '.': [] }) {
  const result = await analyzeRouteTitles({
    files: Object.keys(files),
    read: async (f) => files[f],
    packages: Object.entries(deps).map(([dir, d]) => ({ dir, dependencies: new Set(d) })),
  });
  return {
    files: result.files,
    hits: result.messages.map((m) => {
      const { route, framework, reason } = routeTitleParts(m.message);
      return `${m.file}:${m.line} ${framework} ${route}${reason === 'stored-not-applied' ? ' (stored)' : ''}`;
    }),
    messages: result.messages,
  };
}

const page = (name: string, extra = '') =>
  `${extra}\nexport default function ${name}() {\n  return <main><h1>${name}</h1></main>;\n}\n`;

describe('route titles: Next.js App Router', () => {
  const next = { '.': ['next', 'react'] };

  it('asks about a page when nothing in it or the layouts above it sets a title', async () => {
    const { hits, files, messages } = await run(
      {
        'app/layout.tsx':
          'export const metadata = { description: \'x\' };\nexport default function L({ children }) { return <html lang="en"><body>{children}</body></html>; }\n',
        'app/orders/page.tsx': page('OrdersPage'),
        'app/page.tsx': page('Home', "export const metadata = { title: 'Home' };"),
      },
      next,
    );
    expect(hits).toEqual(['app/orders/page.tsx:2 next-app /orders']);
    expect(messages[0]).toMatchObject({
      component: 'OrdersPage',
      column: 1,
      snippet: 'export default function OrdersPage() {',
    });
    expect(files).toEqual(['app/orders/page.tsx', 'app/page.tsx']);
  });

  it('accepts a title from a layout, generateMetadata, a <title> or an imported component', async () => {
    const { hits } = await run(
      {
        'src/app/layout.tsx': 'export default function L({ children }) { return children; }\n',
        'src/app/account/layout.tsx':
          "export const metadata = { title: { default: 'Account', template: '%s | Account' } };\nexport default function A({ children }) { return children; }\n",
        'src/app/account/orders/page.tsx': page('Orders'),
        'src/app/p/[id]/page.tsx': page(
          'Product',
          "export async function generateMetadata() { return { title: 'P' }; }",
        ),
        'src/app/help/page.tsx': page('Help', "import { HelpHead } from '@/components/HelpHead';"),
        'src/components/HelpHead.tsx': 'export const HelpHead = () => <title>Help</title>;\n',
        'src/app/about/page.tsx':
          'export default function About() {\n  return <main><title>About</title></main>;\n}\n',
      },
      next,
    );
    expect(hits).toEqual([]);
  });

  it('skips parallel-route slots, private folders and packages without Next.js', async () => {
    expect(
      (
        await run(
          { 'app/@modal/login/page.tsx': page('Login'), 'app/_lib/page.tsx': page('X') },
          { '.': ['next'] },
        )
      ).hits,
    ).toEqual([]);
    expect((await run({ 'app/orders/page.tsx': page('Orders') }, { '.': ['react'] })).hits).toEqual(
      [],
    );
  });

  it('checks each Next.js package of a monorepo on its own', async () => {
    const { hits } = await run(
      {
        'apps/shop/app/page.tsx': page('Shop'),
        'apps/blog/app/page.tsx': page('Blog'),
      },
      { '.': [], 'apps/shop': ['next'], 'apps/blog': ['react'] },
    );
    expect(hits).toEqual(['apps/shop/app/page.tsx:2 next-app /']);
  });
});

describe('route titles: Next.js Pages Router', () => {
  const next = { '.': ['next'] };

  it('asks about pages with no <title> when _app sets none', async () => {
    const { hits } = await run(
      {
        'pages/_app.tsx':
          'export default function App({ Component, p }) { return <Component {...p} />; }\n',
        'pages/help.tsx': page('Help'),
        'pages/contact.tsx':
          "import Head from 'next/head';\nexport default function C() {\n  return <><Head><title>Contact</title></Head><h1>C</h1></>;\n}\n",
        'pages/api/orders.ts': 'export default function handler() {}\n',
      },
      next,
    );
    expect(hits).toEqual(['pages/help.tsx:2 next-pages /help']);
  });

  it('stays quiet when _app renders a layout that sets the title', async () => {
    const { hits } = await run(
      {
        'pages/_app.tsx':
          "import { Layout } from '../components/Layout';\nexport default function App({ Component, p }) { return <Layout><Component {...p} /></Layout>; }\n",
        'components/Layout.tsx':
          "import Head from 'next/head';\nexport function Layout({ children }) { return <><Head><title>Shop</title></Head>{children}</>; }\n",
        'pages/help.tsx': page('Help'),
      },
      next,
    );
    expect(hits).toEqual([]);
  });

  it('skips the Pages Router when next.config sets pageExtensions', async () => {
    const { hits } = await run(
      {
        'next.config.js': "module.exports = { pageExtensions: ['page.tsx'] };\n",
        'pages/help.tsx': page('Help'),
      },
      next,
    );
    expect(hits).toEqual([]);
  });
});

describe('route titles: React Router', () => {
  const router = (routes: string, imports = '') =>
    `import { createBrowserRouter } from 'react-router-dom';\n${imports}\nexport const router = createBrowserRouter([\n${routes}\n]);\n`;

  it('asks about a route whose component sets no title, and follows components, hooks and lazy modules', async () => {
    const { hits, files } = await run({
      'src/router.tsx': router(
        [
          "  { path: '/', element: <Home /> },",
          "  { path: '/cart', element: <Cart /> },",
          "  { path: '/help', lazy: () => import('./Help') },",
          "  { path: '/faq', element: <Faq /> },",
          '  { path: \'/old\', element: <Navigate to="/" /> },',
          "  { path: '/x', element: someElement },",
          "  { path: '/ext', element: <External /> },",
        ].join('\n'),
        "import { Home } from './Home';\nimport { Cart } from './Cart';\nimport { Faq } from './Faq';\nimport { External } from '@acme/pages';",
      ),
      'src/Home.tsx': 'export const Home = () => <main><title>Home</title></main>;\n',
      'src/Cart.tsx':
        "import { Price } from './Price';\nexport const Cart = () => <main><Price /></main>;\n",
      'src/Price.tsx': 'export const Price = () => <span>1</span>;\n',
      'src/Help.tsx': "export function Component() { document.title = 'Help'; return null; }\n",
      'src/Faq.tsx':
        "import { usePageTitle } from './usePageTitle';\nexport const Faq = () => { usePageTitle('FAQ'); return null; };\n",
      'src/usePageTitle.ts': 'export function usePageTitle(t: string) { document.title = t; }\n',
    });
    expect(hits).toEqual(['src/router.tsx:8 react-router /cart']);
    expect(files).toEqual(['src/router.tsx']);
  });

  it('lets a layout route or a handle title cover its routes', async () => {
    const { hits } = await run({
      'src/router.tsx': router(
        [
          "  { path: '/account', element: <AccountLayout />, children: [",
          '    { index: true, element: <AccountHome /> },',
          "    { path: 'orders', element: <Orders /> },",
          '  ] },',
          "  { path: '/cart', element: <Cart />, handle: { title: 'Cart' } },",
        ].join('\n'),
        "import { AccountLayout } from './AccountLayout';\nimport { AccountHome, Orders, Cart } from './pages';",
      ),
      'src/AccountLayout.tsx':
        "export function AccountLayout() { useDocumentTitle('Account'); return <Outlet />; }\n",
      'src/pages.tsx':
        'export const AccountHome = () => null;\nexport const Orders = () => null;\nexport const Cart = () => null;\n',
    });
    expect(hits).toEqual([]);
  });

  it('builds child paths from parent routes', async () => {
    const { hits } = await run({
      'src/router.tsx': router(
        "  { path: '/account', element: <AccountLayout />, children: [{ path: 'orders', element: <Orders /> }] },",
        "import { AccountLayout } from './AccountLayout';\nimport { Orders } from './Orders';",
      ),
      'src/AccountLayout.tsx': 'export function AccountLayout() { return <Outlet />; }\n',
      'src/Orders.tsx': 'export const Orders = () => null;\n',
    });
    expect(hits).toEqual(['src/router.tsx:5 react-router /account/orders']);
  });

  it('stays quiet when the app around the route table sets the title', async () => {
    const files = {
      'src/App.tsx': [
        "import { Routes, Route } from 'react-router-dom';",
        "import { Cart } from './Cart';",
        "import { TitleSync } from './TitleSync';",
        'export const App = () => (',
        '  <>',
        '    <TitleSync />',
        '    <Routes><Route path="/cart" element={<Cart />} /></Routes>',
        '  </>',
        ');',
      ].join('\n'),
      'src/Cart.tsx': 'export const Cart = () => null;\n',
      'src/TitleSync.tsx':
        'export function TitleSync() { const { pathname } = useLocation(); useEffect(() => { document.title = pathname; }); return null; }\n',
    };
    expect((await run(files)).hits).toEqual([]);
    // Without TitleSync the route is asked about.
    const without = {
      ...files,
      'src/App.tsx': files['src/App.tsx']
        .replace("import { TitleSync } from './TitleSync';\n", '')
        .replace('    <TitleSync />\n', ''),
    };
    expect((await run(without)).hits).toEqual(['src/App.tsx:5 react-router /cart']);
  });

  it('reads the file that renders the router for a title', async () => {
    const { hits } = await run({
      'src/main.tsx':
        "import { router } from './router';\nimport { Helmet } from 'react-helmet-async';\nrender(<><Helmet defaultTitle=\"Shop\" /><RouterProvider router={router} /></>);\n",
      'src/router.tsx': router(
        "  { path: '/cart', element: <Cart /> },",
        "import { Cart } from './Cart';",
      ),
      'src/Cart.tsx': 'export const Cart = () => null;\n',
    });
    expect(hits).toEqual([]);
  });
});

describe('route titles: Angular', () => {
  const routes = (body: string, imports = '') =>
    `import { Routes } from '@angular/router';\n${imports}\nexport const routes: Routes = [\n${body}\n];\n`;

  it('asks about a route with no title when its component sets none', async () => {
    const { hits } = await run({
      'src/app/app.routes.ts': routes(
        [
          "  { path: '', component: HomeComponent, title: 'Home' },",
          "  { path: 'orders', component: OrdersComponent },",
          "  { path: 'support', component: SupportComponent },",
          "  { path: 'old', redirectTo: 'orders' },",
          "  { path: 'legacy', component: LegacyComponent, data: { title: 'Legacy' } },",
          "  { path: 'account', title: 'Account', children: [{ path: 'profile', component: ProfileComponent }] },",
        ].join('\n'),
        [
          "import { HomeComponent } from './home.component';",
          "import { OrdersComponent } from './orders.component';",
          "import { SupportComponent } from './support.component';",
          "import { LegacyComponent } from './legacy.component';",
          "import { ProfileComponent } from './profile.component';",
        ].join('\n'),
      ),
      'src/app/home.component.ts': 'export class HomeComponent {}\n',
      'src/app/orders.component.ts': 'export class OrdersComponent {}\n',
      'src/app/legacy.component.ts': 'export class LegacyComponent {}\n',
      'src/app/profile.component.ts': 'export class ProfileComponent {}\n',
      'src/app/support.component.ts':
        "export class SupportComponent { constructor() { inject(Title).setTitle('Support'); } }\n",
    });
    expect(hits).toEqual(['src/app/app.routes.ts:9 angular orders']);
  });

  it('passes a parent title on to lazily loaded child routes', async () => {
    const files = {
      'src/app/app.routes.ts': routes(
        "  { path: 'admin', title: 'Admin', loadChildren: () => import('./admin/admin.routes').then((m) => m.ADMIN_ROUTES) },",
      ),
      'src/app/admin/admin.routes.ts': routes(
        "  { path: 'users', component: UsersComponent },",
        "import { UsersComponent } from './users.component';",
      ),
      'src/app/admin/users.component.ts': 'export class UsersComponent {}\n',
    };
    expect((await run(files)).hits).toEqual([]);
    const untitled = {
      ...files,
      'src/app/app.routes.ts': files['src/app/app.routes.ts'].replace("title: 'Admin', ", ''),
    };
    expect((await run(untitled)).hits).toEqual(['src/app/admin/admin.routes.ts:4 angular users']);
  });

  it('stays quiet when a custom TitleStrategy decides every title', async () => {
    const { hits } = await run({
      'src/app/app.routes.ts': routes(
        "  { path: 'orders', component: OrdersComponent },",
        "import { OrdersComponent } from './orders.component';",
      ),
      'src/app/orders.component.ts': 'export class OrdersComponent {}\n',
      'src/app/title.strategy.ts':
        'export class ShopTitle extends TitleStrategy { updateTitle() {} }\n',
    });
    expect(hits).toEqual([]);
  });
});

describe('route titles: Vue Router', () => {
  const router = (routes: string, imports = '', after = '') =>
    `import { createRouter } from 'vue-router';\n${imports}\nexport const router = createRouter({\n  routes: [\n${routes}\n  ],\n});\n${after}`;
  const view = (h1: string) => `<template><main><h1>${h1}</h1></main></template>\n`;

  it('asks about routes with no title, and about a meta.title nothing applies', async () => {
    const { hits } = await run({
      'src/router/index.ts': router(
        [
          "    { path: '/', component: HomeView },",
          "    { path: '/catalog', component: CatalogView, meta: { title: 'Catalog' } },",
          "    { path: '/about', component: () => import('../views/AboutView.vue') },",
          "    { path: '/old', redirect: '/' },",
        ].join('\n'),
        "import HomeView from '../views/HomeView.vue';\nimport CatalogView from '../views/CatalogView.vue';",
      ),
      'src/views/HomeView.vue':
        "<script setup>\nimport { useTitle } from '@vueuse/core';\nuseTitle('Home');\n</script>\n<template><main /></template>\n",
      'src/views/CatalogView.vue': view('Catalog'),
      'src/views/AboutView.vue': view('About'),
    });
    expect(hits).toEqual([
      'src/router/index.ts:7 vue-router /catalog (stored)',
      'src/router/index.ts:8 vue-router /about',
    ]);
  });

  it('accepts meta.title when App.vue copies it into the title, and asks about routes without one', async () => {
    const { hits } = await run({
      'src/router.ts': router(
        [
          "    { path: '/catalog', component: CatalogView, meta: { title: 'Catalog' } },",
          "    { path: '/about', component: AboutView },",
        ].join('\n'),
        "import CatalogView from './CatalogView.vue';\nimport AboutView from './AboutView.vue';",
      ),
      'src/App.vue':
        "<script setup>\nconst route = useRoute();\nwatchEffect(() => { document.title = String(route.meta.title ?? 'Shop'); });\n</script>\n<template><RouterView /></template>\n",
      'src/CatalogView.vue': view('Catalog'),
      'src/AboutView.vue': view('About'),
    });
    expect(hits).toEqual(['src/router.ts:7 vue-router /about']);
  });

  it('stays quiet when the router file sets the title in a hook, and inherits meta from parents', async () => {
    expect(
      (
        await run({
          'src/router.ts': router(
            "    { path: '/about', component: AboutView },",
            "import AboutView from './AboutView.vue';",
            'router.afterEach((to) => { document.title = String(to.name); });\n',
          ),
          'src/AboutView.vue': view('About'),
        })
      ).hits,
    ).toEqual([]);
    expect(
      (
        await run({
          'src/router.ts': router(
            "    { path: '/admin', component: AdminLayout, meta: { title: 'Admin' }, children: [{ path: 'users', component: Users }] },",
            "import AdminLayout from './AdminLayout.vue';\nimport Users from './Users.vue';",
          ),
          'src/App.vue':
            '<script setup>\nconst route = useRoute();\nuseTitle(computed(() => route.meta.title));\n</script>\n<template><RouterView /></template>\n',
          'src/AdminLayout.vue': view('Admin'),
          'src/Users.vue': view('Users'),
        })
      ).hits,
    ).toEqual([]);
  });
});

describe('route titles: robustness', () => {
  it('ignores files that do not parse and modules that only mention a router', async () => {
    const { hits, files } = await run({
      'src/broken.tsx': "import { createBrowserRouter } from 'react-router-dom';\nexport const = ;",
      'src/notes.ts':
        "// we use react-router-dom here\nexport const x = { path: '/a', element: 1 };\n",
    });
    expect(hits).toEqual([]);
    expect(files).toEqual([]);
  });

  it('treats a component it cannot parse as setting a title', async () => {
    const { hits } = await run({
      'src/router.tsx':
        "import { createBrowserRouter } from 'react-router-dom';\nimport { Cart } from './Cart';\nexport const router = createBrowserRouter([{ path: '/cart', element: <Cart /> }]);\n",
      'src/Cart.tsx': 'export const Cart = (;',
    });
    expect(hits).toEqual([]);
  });

  it('reads route tables typed with a type-only router import', async () => {
    const { hits } = await run({
      'src/routes.tsx':
        "import type { RouteObject } from 'react-router-dom';\nimport { Cart } from './Cart';\nexport const routes: RouteObject[] = [{ path: '/cart', element: <Cart /> }];\n",
      'src/Cart.tsx': 'export const Cart = () => null;\n',
    });
    expect(hits).toEqual(['src/routes.tsx:3 react-router /cart']);
  });

  it('survives import cycles', async () => {
    const { hits } = await run({
      'src/router.tsx':
        "import { createBrowserRouter } from 'react-router-dom';\nimport { A } from './A';\nexport const router = createBrowserRouter([{ path: '/a', element: <A /> }]);\n",
      'src/A.tsx': "import { B } from './B';\nexport const A = () => <B />;\n",
      'src/B.tsx': "import { A } from './A';\nexport const B = () => null;\n",
    });
    expect(hits).toEqual(['src/router.tsx:3 react-router /a']);
  });
});

describe('route titles: narrowed scans', () => {
  it('reads layouts outside the reported folders but reports only inside them', async () => {
    const files: Record<string, string> = {
      'app/layout.tsx':
        "export const metadata = { title: 'Shop' };\nexport default function L({ children }) { return children; }\n",
      'app/orders/page.tsx': page('Orders'),
      'pages/help.tsx': page('Help'),
    };
    const result = await analyzeRouteTitles({
      files: Object.keys(files),
      read: async (f) => files[f],
      packages: [{ dir: '.', dependencies: new Set(['next']) }],
      reportable: (f) => insideDirs(f, ['app/orders']),
    });
    // The root layout's title covers /orders, and /help is outside the reported folder.
    expect(result.messages).toEqual([]);
    expect(result.files).toEqual(['app/orders/page.tsx']);
  });

  it.each([
    ['src/app/page.tsx', ['src/app'], true],
    ['src/app/page.tsx', ['./src/app/'], true],
    ['src/app/page.tsx', ['.'], true],
    ['src/application/page.tsx', ['src/app'], false],
    ['lib/a.ts', ['src'], false],
  ])('insideDirs(%s, %j) -> %s', (file, dirs, expected) => {
    expect(insideDirs(file, dirs)).toBe(expected);
  });

  it('normalizes a folder with many trailing slashes quickly', () => {
    const started = Date.now();
    expect(insideDirs('src/a.ts', [`src${'/'.repeat(100_000)}`])).toBe(true);
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('route titles: Nuxt', () => {
  const nuxt = { '.': ['nuxt', 'vue'] };
  const view = (h1: string, script = '') =>
    `${script ? `<script setup>\n${script}\n</script>\n` : ''}<template><main><h1>${h1}</h1></main></template>\n`;

  it('asks about pages that no useHead, layout or app.vue titles', async () => {
    const { hits, files } = await run(
      {
        'pages/index.vue': view('Home', "useHead({ title: 'Home' });"),
        'pages/orders.vue': view('Orders'),
        'pages/catalog.vue': view('Catalog', "definePageMeta({ title: 'Catalog' });"),
        'pages/help.vue': view('Help', "useSeoMeta({ title: 'Help' });"),
        'layouts/default.vue': '<template><div><slot /></div></template>\n',
      },
      nuxt,
    );
    expect(hits).toEqual([
      'pages/orders.vue:1 nuxt /orders',
      'pages/catalog.vue:1 nuxt /catalog (stored)',
    ]);
    expect(files).toEqual([
      'pages/catalog.vue',
      'pages/help.vue',
      'pages/index.vue',
      'pages/orders.vue',
    ]);
  });

  it('accepts a title from the layout, a parent page, app.vue, nuxt.config or an auto-imported component', async () => {
    const quiet = async (files: Record<string, string>) => (await run(files, nuxt)).hits;
    expect(
      await quiet({
        'pages/orders.vue': view('Orders'),
        'layouts/default.vue':
          "<script setup>\nuseHead({ titleTemplate: '%s | Shop', title: 'Shop' });\n</script>\n<template><slot /></template>\n",
      }),
    ).toEqual([]);
    expect(
      await quiet({
        'pages/users.vue': '<template><Title>Users</Title><NuxtPage /></template>\n',
        'pages/users/[id].vue': view('User'),
      }),
    ).toEqual([]);
    expect(
      await quiet({
        'app/pages/orders.vue': view('Orders'),
        'app/app.vue': '<template><Head><Title>Shop</Title></Head><NuxtPage /></template>\n',
      }),
    ).toEqual([]);
    expect(
      await quiet({
        'pages/orders.vue': view('Orders'),
        'nuxt.config.ts':
          "export default defineNuxtConfig({ app: { head: { title: 'Shop' } } });\n",
      }),
    ).toEqual([]);
    expect(
      await quiet({
        'pages/orders.vue': '<template><main><SeoHead page="orders" /></main></template>\n',
        'components/SeoHead.vue':
          "<script setup>\nconst props = defineProps(['page']);\nuseHead({ title: props.page });\n</script>\n<template><span /></template>\n",
      }),
    ).toEqual([]);
    expect(
      await quiet({
        'pages/orders.vue': view('Orders', "usePageMeta('Orders');"),
        'composables/page.ts': 'export function usePageMeta(t) { useHead({ title: t }); }\n',
      }),
    ).toEqual([]);
  });

  it('applies definePageMeta titles that app.vue reads, and respects layout: false', async () => {
    expect(
      (
        await run(
          {
            'pages/catalog.vue': view('Catalog', "definePageMeta({ title: 'Catalog' });"),
            'app.vue':
              '<script setup>\nconst route = useRoute();\nwatch(() => route.meta.title, (t) => { document.title = String(t); });\n</script>\n<template><NuxtPage /></template>\n',
          },
          nuxt,
        )
      ).hits,
    ).toEqual([]);
    expect(
      (
        await run(
          {
            'pages/bare.vue': view('Bare', 'definePageMeta({ layout: false });'),
            'layouts/default.vue':
              "<script setup>\nuseHead({ title: 'Shop' });\n</script>\n<template><slot /></template>\n",
          },
          nuxt,
        )
      ).hits,
    ).toEqual(['pages/bare.vue:1 nuxt /bare']);
  });

  it('stays quiet when an SEO module titles every page, and in packages without Nuxt', async () => {
    expect(
      (
        await run(
          {
            'pages/orders.vue': view('Orders'),
            'nuxt.config.ts': "export default defineNuxtConfig({ modules: ['@nuxtjs/seo'] });\n",
          },
          nuxt,
        )
      ).hits,
    ).toEqual([]);
    expect((await run({ 'pages/orders.vue': view('Orders') }, { '.': ['vue'] })).hits).toEqual([]);
  });
});

describe('route titles: SvelteKit', () => {
  const kit = { '.': ['@sveltejs/kit', 'svelte'] };

  it('asks about a page with no <svelte:head> title when no layout sets one', async () => {
    const { hits, files } = await run(
      {
        'src/routes/+layout.svelte': '<script>\n  import "../app.css";\n</script>\n<slot />\n',
        'src/routes/+page.svelte':
          '<svelte:head><title>Home | Shop</title></svelte:head>\n<h1>Home</h1>\n',
        'src/routes/cart/+page.svelte': '<h1>Cart</h1>\n',
        'src/routes/orders/+page.svelte':
          "<script>\n  import Seo from '$lib/Seo.svelte';\n</script>\n<Seo />\n<h1>Orders</h1>\n",
        'src/lib/Seo.svelte': '<svelte:head><title>Orders | Shop</title></svelte:head>\n',
      },
      kit,
    );
    expect(hits).toEqual(['src/routes/cart/+page.svelte:1 sveltekit /cart']);
    expect(files).toEqual([
      'src/routes/+page.svelte',
      'src/routes/cart/+page.svelte',
      'src/routes/orders/+page.svelte',
    ]);
  });

  it('accepts a title from a layout, app.html or a server hook', async () => {
    const page = { 'src/routes/(shop)/cart/+page.svelte': '<h1>Cart</h1>\n' };
    expect(
      (
        await run(
          {
            ...page,
            'src/routes/(shop)/+layout.svelte':
              '<svelte:head><title>{$page.data.title}</title></svelte:head>\n<slot />\n',
          },
          kit,
        )
      ).hits,
    ).toEqual([]);
    expect(
      (
        await run(
          {
            ...page,
            'src/app.html':
              '<!doctype html>\n<html lang="en">\n<head><title>Shop</title>%sveltekit.head%</head>\n<body>%sveltekit.body%</body>\n</html>\n',
          },
          kit,
        )
      ).hits,
    ).toEqual([]);
  });
});

describe('route titles: React Router framework mode and Remix', () => {
  const rr = { '.': ['react-router', '@react-router/dev'] };
  const module = (name: string, extra = '') =>
    `${extra}\nexport default function ${name}() {\n  return <main><h1>${name}</h1></main>;\n}\n`;

  it('reads app/routes.ts and asks about route modules with no meta or <title>', async () => {
    const { hits, files } = await run(
      {
        'app/root.tsx':
          'import { Meta, Outlet } from \'react-router\';\nexport default function App() {\n  return <html lang="en"><head><Meta /></head><body><Outlet /></body></html>;\n}\n',
        'app/routes.ts': [
          "import { type RouteConfig, index, layout, prefix, route } from '@react-router/dev/routes';",
          'export default [',
          "  index('routes/home.tsx'),",
          "  route('cart', 'routes/cart.tsx'),",
          "  layout('routes/account-layout.tsx', [",
          "    route('account/orders', 'routes/orders.tsx'),",
          '  ]),',
          "  ...prefix('help', [index('routes/help.tsx')]),",
          "  route('api/stock', 'routes/stock.ts'),",
          '] satisfies RouteConfig;',
        ].join('\n'),
        'app/routes/home.tsx': module(
          'Home',
          "export const meta = () => [{ title: 'Home | Shop' }];",
        ),
        'app/routes/cart.tsx': module('Cart'),
        'app/routes/account-layout.tsx':
          "import { Outlet } from 'react-router';\nexport default function AccountLayout() {\n  return <Outlet />;\n}\n",
        'app/routes/orders.tsx': module('Orders'),
        'app/routes/help.tsx': module(
          'Help',
          "export function meta() { return [{ title: 'Help' }]; }",
        ),
        'app/routes/stock.ts': 'export async function loader() { return Response.json([]); }\n',
      },
      rr,
    );
    expect(hits).toEqual([
      'app/routes/cart.tsx:2 react-router-framework /cart',
      'app/routes/orders.tsx:2 react-router-framework /account/orders',
    ]);
    expect(files).toContain('app/routes/home.tsx');
    expect(files).not.toContain('app/routes/stock.ts');
  });

  it('reads flat routes and lets a parent route module or root cover its children', async () => {
    const remix = { '.': ['@remix-run/react', '@remix-run/dev'] };
    const { hits } = await run(
      {
        'app/root.tsx':
          "import { Outlet } from '@remix-run/react';\nexport default function App() { return <Outlet />; }\n",
        'app/routes/_index.tsx': module('Index', "export const meta = () => [{ title: 'Shop' }];"),
        'app/routes/concerts.tsx': module(
          'Concerts',
          "export const meta = () => [{ title: 'Concerts' }];",
        ),
        'app/routes/concerts.$city.tsx': module('City'),
        'app/routes/about/route.tsx': module('About'),
      },
      remix,
    );
    expect(hits).toEqual(['app/routes/about/route.tsx:2 react-router-framework /about']);
    expect(
      (
        await run(
          {
            'app/root.tsx':
              'export default function App() { return <html><head><title>Shop</title></head></html>; }\n',
            'app/routes/about.tsx': module('About'),
          },
          remix,
        )
      ).hits,
    ).toEqual([]);
  });
});

describe('route titles: TanStack Router', () => {
  const tan = { '.': ['@tanstack/react-router', 'react'] };
  const root = (head = '') =>
    `import { createRootRoute, HeadContent, Outlet } from '@tanstack/react-router';\nexport const Route = createRootRoute({${head}\n  component: () => <><HeadContent /><Outlet /></>,\n});\n`;
  const fileRoute = (path: string, opts: string) =>
    `import { createFileRoute } from '@tanstack/react-router';\nexport const Route = createFileRoute('${path}')({\n${opts}\n});\nfunction Page() { return <main><h1>Page</h1></main>; }\n`;

  it('asks about file routes with no head title when the root sets none', async () => {
    const { hits } = await run(
      {
        'src/routes/__root.tsx': root(),
        'src/routes/index.tsx': fileRoute(
          '/',
          "  head: () => ({ meta: [{ title: 'Home | Shop' }] }),\n  component: Page,",
        ),
        'src/routes/cart.tsx': fileRoute('/cart', '  component: Page,'),
        'src/routes/posts.tsx': fileRoute(
          '/posts',
          "  head: () => ({ meta: [{ title: 'Posts' }] }),\n  component: Page,",
        ),
        'src/routes/posts.$postId.tsx': fileRoute('/posts/$postId', '  component: Page,'),
        'src/routes/_auth.tsx': fileRoute('/_auth', '  component: Page,'),
        'src/routes/_auth.settings.tsx': fileRoute('/_auth/settings', '  component: Page,'),
        'src/routeTree.gen.ts':
          "import { createFileRoute } from '@tanstack/react-router';\nconst AboutLazy = createFileRoute('/about')();\n",
      },
      tan,
    );
    expect(hits).toEqual([
      'src/routes/cart.tsx:2 tanstack-router /cart',
      'src/routes/_auth.settings.tsx:2 tanstack-router /settings',
    ]);
  });

  it('stays quiet when the root route sets a title, and reads code-based routes', async () => {
    expect(
      (
        await run(
          {
            'src/routes/__root.tsx': root("\n  head: () => ({ meta: [{ title: 'Shop' }] }),"),
            'src/routes/cart.tsx': fileRoute('/cart', '  component: Page,'),
          },
          tan,
        )
      ).hits,
    ).toEqual([]);
    const { hits } = await run(
      {
        'src/router.tsx': [
          "import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';",
          "import { About } from './About';",
          'const rootRoute = createRootRoute();',
          "const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Home });",
          "const aboutRoute = createRoute({ getParentRoute: () => rootRoute, path: '/about', component: About });",
          "const cartRoute = createRoute({ getParentRoute: () => rootRoute, path: '/cart', component: () => <h1>Cart</h1> });",
          'function Home() { return <title>Home</title>; }',
          'export const router = createRouter({ routeTree: rootRoute.addChildren([indexRoute, aboutRoute, cartRoute]) });',
        ].join('\n'),
        'src/About.tsx':
          "export function About() { useDocumentTitle('About'); return <h1>About</h1>; }\n",
      },
      tan,
    );
    expect(hits).toEqual(['src/router.tsx:6 tanstack-router /cart']);
  });
});
