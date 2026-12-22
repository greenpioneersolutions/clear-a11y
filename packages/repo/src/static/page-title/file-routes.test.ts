import {
  flatParent,
  flatPath,
  flatRouteFiles,
  isFlatIndex,
  isFlatPathless,
  isTanstackPathless,
  nuxtPageRoute,
  nuxtParentPages,
  splitFlatId,
  svelteKitLayouts,
  svelteKitRoute,
  tanstackLabel,
  tanstackParent,
} from './file-routes.js';

describe('file routes: Nuxt', () => {
  it.each([
    ['shop/pages/index.vue', '/'],
    ['shop/pages/orders/index.vue', '/orders'],
    ['shop/pages/users/[id].vue', '/users/[id]'],
    ['shop/pages/(marketing)/about.vue', '/about'],
    ['shop/pages/help.tsx', '/help'],
  ])('%s -> %s', (file, route) => {
    expect(nuxtPageRoute(file, 'shop/pages')).toBe(route);
  });

  it.each([
    'shop/pages/-draft.vue',
    'shop/pages/-old/page.vue',
    'shop/pages/orders.test.ts',
    'shop/pages/readme.md',
    'shop/components/Card.vue',
  ])('%s is not a page', (file) => {
    expect(nuxtPageRoute(file, 'shop/pages')).toBeUndefined();
  });

  it('finds the parent pages of a nested page', () => {
    const files = new Set(['pages/users.vue', 'pages/users/[id].vue', 'pages/users/[id]/edit.vue']);
    expect(nuxtParentPages('pages/users/[id]/edit.vue', 'pages', files)).toEqual([
      'pages/users/[id].vue',
      'pages/users.vue',
    ]);
    expect(nuxtParentPages('pages/index.vue', 'pages', files)).toEqual([]);
  });
});

describe('file routes: SvelteKit', () => {
  it.each([
    ['src/routes/+page.svelte', '/'],
    ['src/routes/cart/+page.svelte', '/cart'],
    ['src/routes/(shop)/orders/[id]/+page.svelte', '/orders/[id]'],
    ['src/routes/admin/+page@.svelte', '/admin'],
  ])('%s -> %s', (file, route) => {
    expect(svelteKitRoute(file, 'src/routes')).toBe(route);
  });

  it.each(['src/routes/+layout.svelte', 'src/routes/cart/+page.ts', 'src/lib/Seo.svelte'])(
    '%s is not a page',
    (file) => {
      expect(svelteKitRoute(file, 'src/routes')).toBeUndefined();
    },
  );

  it('lists the layouts above a page, nearest first', () => {
    const byDir = new Map([
      ['src/routes', ['src/routes/+layout.svelte', 'src/routes/+page.svelte']],
      ['src/routes/(shop)', ['src/routes/(shop)/+layout@.svelte']],
      ['src/routes/(shop)/cart', ['src/routes/(shop)/cart/+page.svelte']],
    ]);
    expect(svelteKitLayouts('src/routes/(shop)/cart/+page.svelte', 'src/routes', byDir)).toEqual([
      'src/routes/(shop)/+layout@.svelte',
      'src/routes/+layout.svelte',
    ]);
  });
});

describe('file routes: React Router flat routes', () => {
  it('splits ids on dots, keeping escaped ones', () => {
    expect(splitFlatId('concerts.$city')).toEqual(['concerts', '$city']);
    expect(splitFlatId('sitemap[.]xml')).toEqual(['sitemap[.]xml']);
  });

  it('lists route modules and folder routes, not other files', () => {
    const routes = flatRouteFiles(
      [
        'app/routes/_index.tsx',
        'app/routes/concerts.tsx',
        'app/routes/concerts.$city.tsx',
        'app/routes/about/route.tsx',
        'app/routes/about/Hero.tsx',
        'app/routes/session.server.ts',
        'app/routes/styles.css',
      ],
      'app/routes',
    );
    expect(routes.map((r) => r.id)).toEqual(['_index', 'concerts', 'concerts.$city', 'about']);
  });

  it('finds parents, index routes, pathless layouts and paths', () => {
    const ids = new Set(['concerts', 'concerts.$city', '_auth', '_auth.login', 'concerts_.mine']);
    const route = (id: string) => ({ file: `${id}.tsx`, id, segments: splitFlatId(id) });
    expect(flatParent(route('concerts.$city'), ids)).toBe('concerts');
    expect(flatParent(route('_auth.login'), ids)).toBe('_auth');
    expect(flatParent(route('concerts_.mine'), ids)).toBeUndefined();
    expect(isFlatIndex(['concerts', '_index'])).toBe(true);
    expect(isFlatPathless(['_auth'])).toBe(true);
    expect(isFlatPathless(['_index'])).toBe(false);
    expect(flatPath(['concerts', '$city'])).toBe('/concerts/:city');
    expect(flatPath(['_auth', 'login'])).toBe('/login');
    expect(flatPath(['concerts_', 'mine'])).toBe('/concerts/mine');
    expect(flatPath(['_index'])).toBe('/');
    expect(flatPath(['files', '$'])).toBe('/files/*');
  });
});

describe('file routes: TanStack Router', () => {
  it('finds the parent of a route among the other paths', () => {
    const paths = new Set([
      '/',
      '/posts',
      '/posts/',
      '/posts/$postId',
      '/_auth',
      '/_auth/settings',
    ]);
    expect(tanstackParent('/posts/$postId', paths)).toBe('/posts');
    expect(tanstackParent('/posts/', paths)).toBe('/posts');
    expect(tanstackParent('/_auth/settings', paths)).toBe('/_auth');
    expect(tanstackParent('/about', paths)).toBeUndefined();
    expect(tanstackParent('/', paths)).toBeUndefined();
  });

  it('labels routes without pathless segments and spots pathless layouts', () => {
    expect(tanstackLabel('/_auth/settings')).toBe('/settings');
    expect(tanstackLabel('/posts/')).toBe('/posts');
    expect(tanstackLabel('/')).toBe('/');
    expect(isTanstackPathless('/_auth')).toBe(true);
    expect(isTanstackPathless('/posts/')).toBe(false);
  });
});
