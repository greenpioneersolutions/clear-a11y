import type { AstNode } from '../element.js';
import { parseSource } from './ast.js';
import {
  nextAppRoute,
  nextLayoutChain,
  nextPagesRoute,
  routeTrees,
  type RouteNode,
  type RouterKind,
} from './routes.js';

const trees = (code: string, kind: RouterKind, file = 'src/router.tsx') => {
  const ast = parseSource(file, code) as AstNode;
  return routeTrees(ast, kind, code);
};

/** A compact view: path, targets, flags and children. */
const view = (n: RouteNode): unknown => ({
  path: n.path ?? (n.index ? '(index)' : undefined),
  targets: n.targets.map((t) => t.name ?? t.specifier),
  ...(n.redirect ? { redirect: true } : {}),
  ...(n.opaque ? { opaque: true } : {}),
  ...(n.ownTitle ? { ownTitle: true } : {}),
  ...(n.storedTitle ? { storedTitle: true } : {}),
  ...(n.childrenFrom ? { childrenFrom: n.childrenFrom } : {}),
  ...(n.children.length ? { children: n.children.map(view) } : {}),
});

describe('routeTrees: React Router', () => {
  it('reads object routes, lazy modules, handles, redirects and nested children', () => {
    const code = [
      "import { createBrowserRouter, Navigate } from 'react-router-dom';",
      'export const router = createBrowserRouter([',
      "  { path: '/', element: <Suspense><Home /></Suspense> },",
      "  { path: '/cart', Component: Cart, handle: { title: 'Cart' } },",
      "  { path: '/help', lazy: () => import('./pages/Help') },",
      '  { path: \'/old\', element: <Navigate to="/" /> },',
      "  { path: '/x', element: page },",
      "  { path: '/account', element: <AccountLayout />, children: [{ index: true, element: <AccountHome /> }] },",
      ']);',
    ].join('\n');
    const [first] = trees(code, 'react-router');
    expect(first?.line).toBe(3);
    expect(first?.column).toBe(3);
    expect(first?.snippet).toBe("{ path: '/', element: <Suspense><Home /></Suspense> }");
    expect(trees(code, 'react-router').map(view)).toEqual([
      { path: '/', targets: ['Home'] },
      { path: '/cart', targets: ['Cart'], storedTitle: true },
      { path: '/help', targets: ['./pages/Help'] },
      { path: '/old', targets: [], redirect: true },
      { path: '/x', targets: [], opaque: true },
      {
        path: '/account',
        targets: ['AccountLayout'],
        children: [{ path: '(index)', targets: ['AccountHome'] }],
      },
    ]);
  });

  it('reads <Route> elements, including React Router 5 render props and children', () => {
    const code = [
      "import { Route, Routes } from 'react-router-dom';",
      'export const App = () => (',
      '  <Routes>',
      '    <Route path="/" element={<Home />} />',
      '    <Route path="/shop" element={<ShopLayout />}>',
      '      <Route index element={<ShopHome />} />',
      '      <Route path="item" Component={Item} />',
      '    </Route>',
      '    <Route path="/v5" render={() => <Legacy />} />',
      '    <Route path="/kids"><Kids /></Route>',
      '  </Routes>',
      ');',
    ].join('\n');
    expect(trees(code, 'react-router').map(view)).toEqual([
      { path: '/', targets: ['Home'] },
      {
        path: '/shop',
        targets: ['ShopLayout'],
        children: [
          { path: '(index)', targets: ['ShopHome'] },
          { path: 'item', targets: ['Item'] },
        ],
      },
      { path: '/v5', targets: ['Legacy'] },
      { path: '/kids', targets: ['Kids'] },
    ]);
  });

  it('attaches child tables declared in another variable', () => {
    const code = [
      "import { useRoutes } from 'react-router-dom';",
      "const accountRoutes = [{ path: 'orders', element: <Orders /> }];",
      "export const routes = [{ path: '/account', element: <Account />, children: accountRoutes }];",
    ].join('\n');
    expect(trees(code, 'react-router').map(view)).toEqual([
      {
        path: '/account',
        targets: ['Account'],
        childrenFrom: { name: 'accountRoutes' },
        children: [{ path: 'orders', targets: ['Orders'] }],
      },
    ]);
  });

  it('ignores objects that are not routes', () => {
    expect(trees("const api = { path: '/api', method: 'GET' };", 'react-router')).toEqual([]);
  });
});

describe('routeTrees: Angular', () => {
  it('reads component, loadComponent, title, data, redirects and loadChildren', () => {
    const code = [
      "import { Routes } from '@angular/router';",
      'export const routes: Routes = [',
      "  { path: '', component: HomeComponent, title: 'Home' },",
      "  { path: 'orders', component: OrdersComponent },",
      "  { path: 'old', redirectTo: 'orders' },",
      "  { path: 'legacy', component: LegacyComponent, data: { pageTitle: 'Legacy' } },",
      "  { path: 'audit', loadComponent: () => import('./audit.component').then((m) => m.AuditComponent) },",
      "  { path: 'admin', loadChildren: () => import('./admin/admin.routes').then((m) => m.ADMIN_ROUTES) },",
      "  { path: 'v8', loadChildren: './v8/v8.module#V8Module' },",
      "  { path: 'account', title: 'Account', children: [{ path: 'profile', component: ProfileComponent }] },",
      '];',
    ].join('\n');
    expect(trees(code, 'angular', 'src/app/app.routes.ts').map(view)).toEqual([
      { path: '', targets: ['HomeComponent'], ownTitle: true },
      { path: 'orders', targets: ['OrdersComponent'] },
      { path: 'old', targets: [], redirect: true },
      { path: 'legacy', targets: ['LegacyComponent'], storedTitle: true },
      { path: 'audit', targets: ['./audit.component'] },
      { path: 'admin', targets: [], childrenFrom: { specifier: './admin/admin.routes' } },
      { path: 'v8', targets: [], childrenFrom: { specifier: './v8/v8.module' } },
      {
        path: 'account',
        targets: [],
        ownTitle: true,
        children: [{ path: 'profile', targets: ['ProfileComponent'] }],
      },
    ]);
  });
});

describe('routeTrees: Vue Router', () => {
  it('reads component, components, meta.title and redirects', () => {
    const code = [
      "import { createRouter } from 'vue-router';",
      'export const router = createRouter({',
      '  routes: [',
      "    { path: '/', component: HomeView, meta: { title: 'Home' } },",
      "    { path: '/about', component: () => import('../views/AboutView.vue') },",
      "    { path: '/split', components: { default: Main, side: Side } },",
      "    { path: '/old', redirect: '/' },",
      "    { path: '/x', component: Page, meta: shared },",
      "    { path: '/admin', component: AdminLayout, children: [{ path: 'users', component: Users }] },",
      '  ],',
      '});',
    ].join('\n');
    expect(trees(code, 'vue-router', 'src/router/index.ts').map(view)).toEqual([
      { path: '/', targets: ['HomeView'], storedTitle: true },
      { path: '/about', targets: ['../views/AboutView.vue'] },
      { path: '/split', targets: ['Main', 'Side'] },
      { path: '/old', targets: [], redirect: true },
      { path: '/x', targets: ['Page'], storedTitle: true },
      {
        path: '/admin',
        targets: ['AdminLayout'],
        children: [{ path: 'users', targets: ['Users'] }],
      },
    ]);
  });
});

describe('Next.js routes', () => {
  it.each([
    ['app/page.tsx', '/'],
    ['app/orders/page.tsx', '/orders'],
    ['app/(shop)/cart/page.jsx', '/cart'],
    ['app/products/[id]/page.tsx', '/products/[id]'],
    ['app/orders/layout.tsx', undefined],
    ['app/orders/OrderList.tsx', undefined],
    ['app/_components/page.tsx', undefined],
    ['app/@modal/login/page.tsx', undefined],
    ['app/(.)photo/page.tsx', undefined],
    ['src/page.tsx', undefined],
  ])('App Router %s -> %s', (file, route) => {
    expect(nextAppRoute(file, 'app')).toBe(route);
  });

  it('finds the layout chain up to the app folder', () => {
    const files = [
      'web/app/layout.tsx',
      'web/app/page.tsx',
      'web/app/account/layout.tsx',
      'web/app/account/orders/page.tsx',
      'web/app/account/orders/head.tsx',
      'web/app/account/orders/Table.tsx',
    ];
    const byDir = new Map<string, string[]>();
    for (const f of files) {
      const dir = f.slice(0, f.lastIndexOf('/'));
      byDir.set(dir, [...(byDir.get(dir) ?? []), f]);
    }
    expect(nextLayoutChain('web/app/account/orders/page.tsx', 'web/app', byDir)).toEqual([
      'web/app/account/orders/head.tsx',
      'web/app/account/layout.tsx',
      'web/app/layout.tsx',
    ]);
  });

  it.each([
    ['pages/index.tsx', '/'],
    ['pages/orders/index.tsx', '/orders'],
    ['pages/orders/[id].tsx', '/orders/[id]'],
    ['pages/legacy/help.js', '/legacy/help'],
    ['pages/_app.tsx', undefined],
    ['pages/_document.tsx', undefined],
    ['pages/api/orders.ts', undefined],
    ['pages/styles.css', undefined],
  ])('Pages Router %s -> %s', (file, route) => {
    expect(nextPagesRoute(file, 'pages')).toBe(route);
  });
});
