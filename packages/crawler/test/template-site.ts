/**
 * A small shop with known templates, as DOM skeletons, for the template and sample tests (#183).
 * Every page shares the same header, navigation and footer. The templates are:
 * home, product (3 pages: different numbers of reviews, one with a sale badge), blog post (2 pages
 * with different content), contact, privacy policy, and help (2 articles plus the help home).
 */
import type { PageShape, SkeletonNode } from '../src/template.js';

/** `h('main', h('h1'), h('p'))`; a role goes after a colon: `h('nav:navigation', ...)`. */
export function h(spec: string, ...children: SkeletonNode[]): SkeletonNode {
  const [tag, role] = spec.split(':') as [string, string | undefined];
  return role ? { tag, role, children } : { tag, children };
}

const times = (n: number, node: () => SkeletonNode) => Array.from({ length: n }, node);

const header = () =>
  h(
    'header',
    h('a'),
    h('nav:navigation', h('ul', ...times(5, () => h('li', h('a'))))),
    h('form:search', h('label'), h('input'), h('button')),
  );
const footer = () =>
  h(
    'footer',
    h('div', h('h2'), h('ul', ...times(4, () => h('li', h('a'))))),
    h('div', h('h2'), h('ul', ...times(3, () => h('li', h('a'))))),
    h('p'),
  );

/** A page with the site's header and footer around `main`. */
export const page = (...main: SkeletonNode[]): SkeletonNode =>
  h('body', h('a'), header(), h('main', ...main), footer());

const product = (reviews: number, sale = false) =>
  page(
    h(
      'div',
      h('img'),
      h(
        'div',
        ...(sale ? [h('span')] : []),
        h('h1'),
        h('p'),
        h('p'),
        h('form', h('select'), h('button')),
      ),
    ),
    h(
      'section',
      h('h2'),
      h('ul', ...times(reviews, () => h('li', h('blockquote', h('p')), h('p')))),
    ),
  );

const post = (...content: SkeletonNode[]) =>
  page(h('article', h('h1'), h('p', h('time')), h('div', ...content)));

const helpArticle = (steps: number) =>
  page(
    h('nav:navigation', h('ol', h('li', h('a')), h('li', h('a')))),
    h('article', h('h1'), h('ol', ...times(steps, () => h('li', h('p')))), h('aside', h('p'))),
  );

const SITE = 'https://shop.test';

/** The pages in crawl order, with the template each one belongs to. */
export const TEMPLATE_SITE: (PageShape & { expected: string })[] = [
  {
    url: `${SITE}/`,
    title: 'Shop',
    expected: 'home',
    skeleton: page(
      h('section', h('h1'), h('p'), h('a')),
      h(
        'section',
        h('h2'),
        h('ul', ...times(6, () => h('li', h('article', h('h3'), h('img'), h('p'))))),
      ),
      h('section', h('h2'), h('form', h('label'), h('input'), h('button'))),
    ),
  },
  { url: `${SITE}/products/1`, title: 'Kettle | Shop', expected: 'product', skeleton: product(1) },
  {
    url: `${SITE}/products/2`,
    title: 'Toaster | Shop',
    expected: 'product',
    skeleton: product(12),
  },
  {
    url: `${SITE}/blog/hello-world-again`,
    title: 'Hello world again | Shop',
    expected: 'post',
    skeleton: post(h('p'), h('h2'), h('p'), h('ul', h('li'), h('li'))),
  },
  {
    url: `${SITE}/products/3`,
    title: 'Privacy screen | Shop',
    expected: 'product',
    skeleton: product(4, true),
  },
  {
    url: `${SITE}/blog/2026-plans`,
    title: 'Plans for 2026 | Shop',
    expected: 'post',
    skeleton: post(h('p'), h('blockquote', h('p')), h('figure', h('img'))),
  },
  {
    url: `${SITE}/contact-us`,
    title: 'Contact us | Shop',
    expected: 'contact',
    skeleton: page(
      h('h1'),
      h('p'),
      h(
        'form',
        h('label'),
        h('input'),
        h('label'),
        h('input'),
        h('label'),
        h('textarea'),
        h('button'),
      ),
    ),
  },
  {
    url: `${SITE}/privacy-policy`,
    title: 'Privacy policy | Shop',
    expected: 'privacy',
    skeleton: page(h('h1'), h('p'), h('h2'), h('p'), h('h2'), h('p')),
  },
  {
    url: `${SITE}/help/`,
    title: 'Help | Shop',
    expected: 'help-home',
    skeleton: page(h('h1'), h('ul', ...times(8, () => h('li', h('a', h('h2'), h('p')))))),
  },
  {
    url: `${SITE}/help/returns`,
    title: 'Returns | Shop',
    expected: 'help-article',
    skeleton: helpArticle(3),
  },
  {
    url: `${SITE}/help/delivery`,
    title: 'Delivery | Shop',
    expected: 'help-article',
    skeleton: helpArticle(5),
  },
];

/** The site's pages without the `expected` label. */
export const SITE_PAGES: PageShape[] = TEMPLATE_SITE.map(({ expected: _, ...p }) => p);

/** The expected grouping: lists of URLs, one per template, in order of first appearance. */
export function expectedGroups(): string[][] {
  const groups = new Map<string, string[]>();
  for (const p of TEMPLATE_SITE) groups.set(p.expected, [...(groups.get(p.expected) ?? []), p.url]);
  return [...groups.values()];
}
