import type { AstNode } from '../element.js';
import { importBindings, importSpecifiers, parseSource, topLevelNames } from './ast.js';
import { isTitleCallName, readsRouteTitle, routerHookSetsTitle, titleSignals } from './evidence.js';

const parse = (code: string, file = 'src/Page.tsx'): AstNode => {
  const ast = parseSource(file, code);
  if (!ast) throw new Error(`did not parse: ${code}`);
  return ast;
};
const kinds = (code: string, file?: string) => titleSignals(parse(code, file)).map((s) => s.kind);

describe('titleSignals', () => {
  it.each([
    ["document.title = 'Cart';", 'document.title'],
    ["window.document.title = 'Cart';", 'document.title'],
    ["document['title'] = 'Cart';", 'document.title'],
    ['export const A = () => <title>Cart</title>;', 'title-element'],
    ['export const A = () => <Head><title>Cart</title></Head>;', 'title-element'],
    ['export const A = () => <Title>Cart</Title>;', 'title-component'],
    ['export const A = () => <DocumentTitle title="Cart" />;', 'title-component'],
    ['export const A = () => <Helmet title="Cart" />;', 'title-prop'],
    ['export const A = () => <NextSeo title="Cart" />;', 'title-prop'],
    ['export const A = () => <Layout pageTitle="Cart">x</Layout>;', 'title-prop'],
    ['export const A = () => <Helmet defaultTitle="Shop" />;', 'title-prop'],
    ["useDocumentTitle('Cart');", 'title-call'],
    ["useTitle('Cart');", 'title-call'],
    ["this.titleService.setTitle('Cart');", 'title-call'],
    ["useHead({ title: 'Cart' });", 'title-call'],
    ["useSeoMeta({ title: 'Cart' });", 'title-call'],
    ["export const metadata = { title: 'Cart' };", 'metadata'],
    ["export const metadata: Metadata = { title: { absolute: 'Cart' } };", 'metadata'],
    ['export const metadata = shared;', 'metadata'],
    ['export const metadata = { ...base };', 'metadata'],
    ['export async function generateMetadata() { return {}; }', 'metadata'],
    ["export { metadata } from './shared';", 'metadata'],
    ["export const meta = () => [{ title: 'Cart' }];", 'route-module-meta'],
    ['export class AppTitle extends TitleStrategy {}', 'title-strategy'],
  ])('%s -> %s', (code, kind) => {
    expect(kinds(code)).toContain(kind);
  });

  it.each([
    "// document.title = 'Cart'",
    "const s = 'document.title = 1';",
    "export const metadata = { description: 'No title here' };",
    'export const A = () => <Card title="Price">x</Card>;',
    'export const A = () => <Section title="Orders">x</Section>;',
    'export const A = () => <CardTitle>Price</CardTitle>;',
    'export const A = () => <abbr title="Kilogram">kg</abbr>;',
    'const t = document.title;',
    "subtitle('x'); getTitle(); useTitles(); Title();",
    "export const routes = [{ path: 'a', title: 'A' }];",
    "export const routes = [{ path: '/a', meta: { title: 'A' } }];",
  ])('no signal: %s', (code) => {
    expect(kinds(code)).toEqual([]);
  });

  it('reads <title> and <Title> in Vue templates and title calls in <script setup>', () => {
    expect(kinds('<template><Title>Cart</Title></template>', 'src/Cart.vue')).toEqual([
      'title-element',
    ]);
    expect(
      kinds(
        "<script setup lang=\"ts\">\nimport { useHead } from '@unhead/vue';\nuseHead({ title: 'Cart' });\n</script>\n<template><main /></template>",
        'src/Cart.vue',
      ),
    ).toEqual(['title-call']);
    expect(kinds('<template><main><h1>Cart</h1></main></template>', 'src/Cart.vue')).toEqual([]);
  });

  it('gives each signal its line', () => {
    expect(titleSignals(parse("\n\ndocument.title = 'x';"))).toEqual([
      { kind: 'document.title', line: 3 },
    ]);
  });
});

describe('isTitleCallName', () => {
  it.each([
    'useTitle',
    'usePageTitle',
    'useDocumentTitle',
    'setTitle',
    'updatePageTitle',
    'useHead',
  ])('%s', (name) => expect(isTitleCallName(name)).toBe(true));
  it.each(['Title', 'getTitle', 'useTitles', 'subtitle', 'useState', 'title'])('not %s', (name) =>
    expect(isTitleCallName(name)).toBe(false),
  );
  it('handles a long identifier quickly', () => {
    const long = `use${'a'.repeat(100_000)}Titl`;
    const started = Date.now();
    expect(isTitleCallName(long)).toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('readsRouteTitle', () => {
  it.each([
    'document.title = to.meta.title;',
    'useTitle(computed(() => route.meta?.title));',
    "title.setTitle(snapshot.data['title']);",
    'const t = match.handle.title;',
  ])('%s', (code) => expect(readsRouteTitle(parse(code, 'src/a.ts'))).toBe(true));
  it.each(['const t = to.meta.description;', 'const t = props.title;', 'const t = meta[key];'])(
    'not %s',
    (code) => expect(readsRouteTitle(parse(code, 'src/a.ts'))).toBe(false),
  );
});

describe('routerHookSetsTitle', () => {
  it('finds a navigation hook that sets the title', () => {
    expect(
      routerHookSetsTitle(
        parse(
          "router.afterEach((to) => { document.title = String(to.meta.title ?? 'Shop'); });",
          'a.ts',
        ),
      ),
    ).toBe(true);
    expect(
      routerHookSetsTitle(parse('router.beforeEach((to, from, next) => { next(); });', 'a.ts')),
    ).toBe(false);
    expect(routerHookSetsTitle(parse("afterEach(() => { document.title = 'x'; });", 'a.ts'))).toBe(
      false,
    );
  });
});

describe('module helpers', () => {
  it('lists imports, re-exports, dynamic imports and require calls, not type-only imports', () => {
    const ast = parse(
      [
        "import { a } from './a';",
        "import type { T } from './types';",
        "export { b } from './b';",
        "export * from './c';",
        "const d = () => import('./d');",
        "const e = require('./e');",
      ].join('\n'),
      'src/x.ts',
    );
    expect(importSpecifiers(ast).sort()).toEqual(['./a', './b', './c', './d', './e']);
  });

  it('binds lazy components to the module they load', () => {
    const ast = parse(
      [
        "import Home from './Home';",
        "import { Cart as Basket } from './Cart';",
        "import * as Pages from './pages';",
        "const Help = lazy(() => import('./Help'));",
        "const About = defineAsyncComponent(() => import('./About.vue'));",
      ].join('\n'),
    );
    expect(Object.fromEntries(importBindings(ast))).toEqual({
      Home: './Home',
      Basket: './Cart',
      Pages: './pages',
      Help: './Help',
      About: './About.vue',
    });
  });

  it('lists top-level names', () => {
    const ast = parse(
      'export function A() {}\nconst B = 1;\nclass C {}\nexport default function D() {}\n',
    );
    expect([...topLevelNames(ast)].sort()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('returns undefined for source that does not parse', () => {
    expect(parseSource('src/a.tsx', 'export const = ;')).toBeUndefined();
  });
});
