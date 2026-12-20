import { expectedGroups, h, page, SITE_PAGES } from '../test/template-site.js';
import {
  captureSkeleton,
  groupByTemplate,
  isVariablePattern,
  jaccard,
  skeletonPaths,
  templateSignature,
  urlPattern,
  type PageShape,
  type SkeletonElement,
} from './template.js';

/** A fake DOM element: tag, attributes and children. */
const el = (
  tagName: string,
  attrs: Record<string, string> = {},
  ...children: SkeletonElement[]
): SkeletonElement => ({
  tagName,
  getAttribute: (name) => attrs[name] ?? null,
  children,
});

describe('captureSkeleton', () => {
  it('keeps tags and roles only, and skips what does not shape the layout', () => {
    const body = el(
      'BODY',
      { id: 'top', class: 'theme-dark' },
      el('SCRIPT'),
      el('HEADER', { role: 'banner', 'aria-label': 'Site header' }, el('A', { href: '/' })),
      el('DIV', { hidden: '' }, el('P')),
      el('svg', {}, el('path')),
      el('MAIN', { id: 'content', role: ' Main  region' }, el('H1', { class: 'title' })),
      el('STYLE'),
    );
    expect(captureSkeleton(body, { depth: 12, children: 200 })).toEqual({
      tag: 'body',
      children: [
        { tag: 'header', role: 'banner', children: [{ tag: 'a', children: [] }] },
        { tag: 'svg', children: [] },
        { tag: 'main', role: 'main', children: [{ tag: 'h1', children: [] }] },
      ],
    });
  });

  it('stops at the depth and child limits', () => {
    const deep = el('BODY', {}, el('DIV', {}, el('DIV', {}, el('DIV'))));
    expect(captureSkeleton(deep, { depth: 2, children: 200 })).toEqual({
      tag: 'body',
      children: [{ tag: 'div', children: [{ tag: 'div', children: [] }] }],
    });
    const wide = el('UL', {}, el('LI'), el('LI'), el('LI'));
    expect(captureSkeleton(wide, { depth: 12, children: 2 }).children).toHaveLength(2);
  });
});

describe('templateSignature', () => {
  it('counts a run of identical siblings once, so list length does not matter', () => {
    const list = (n: number) => h('ul', ...Array.from({ length: n }, () => h('li', h('a'))));
    expect(templateSignature(list(3))).toBe(templateSignature(list(30)));
    expect(templateSignature(list(3))).toBe('ul(li(a))');
    expect(templateSignature(h('main:main', h('h1'), h('p'), h('p'), h('h2')))).toBe(
      'main[main](h1,p,h2)',
    );
  });

  it('differs when the structure differs', () => {
    expect(templateSignature(page(h('h1'), h('form')))).not.toBe(
      templateSignature(page(h('h1'), h('table'))),
    );
  });
});

describe('skeletonPaths and jaccard', () => {
  it('lists every root-to-element path up to the depth limit', () => {
    const paths = skeletonPaths(h('body', h('main:main', h('h1'), h('div', h('p')))), 2);
    expect([...paths]).toEqual([
      'body',
      'body>main[main]',
      'body>main[main]>h1',
      'body>main[main]>div',
    ]);
  });

  it('measures shared paths over all paths', () => {
    expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(1 / 3);
    expect(jaccard(new Set(), new Set())).toBe(1);
    // A light item counts for less: 0.1 shared of 0.1 + 1 + 1.
    const light = (x: string) => (x === 'b' ? 0.1 : 1);
    expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']), light)).toBeCloseTo(0.1 / 2.1);
    expect(jaccard(new Set(['a']), new Set())).toBe(0);
  });
});

describe('urlPattern', () => {
  it('replaces numbers, ids and slugs, and keeps query parameter names only', () => {
    expect(urlPattern('https://a.test/products/42?color=red&size=m')).toBe(
      '/products/:n?color&size',
    );
    expect(urlPattern('https://a.test/orders/3f2a9c1e7b')).toBe('/orders/:id');
    expect(urlPattern('https://a.test/u/123e4567-e89b-12d3-a456-426614174000')).toBe('/u/:id');
    expect(urlPattern('https://a.test/blog/hello-world-again')).toBe('/blog/:slug');
    expect(urlPattern('https://a.test/blog/2026-plans')).toBe('/blog/:slug');
  });

  it('keeps short words and first-level paths, which name sections rather than items', () => {
    expect(urlPattern('https://a.test/contact-us')).toBe('/contact-us');
    expect(urlPattern('https://a.test/terms-of-service')).toBe('/terms-of-service');
    expect(urlPattern('https://a.test/help/returns')).toBe('/help/returns');
    expect(urlPattern('https://a.test/')).toBe('/');
    expect(isVariablePattern('/products/:n')).toBe(true);
    expect(isVariablePattern('/help/returns')).toBe(false);
  });
});

describe('groupByTemplate', () => {
  it('finds the known templates of the fixture site', () => {
    const templates = groupByTemplate(SITE_PAGES);
    expect(templates.map((t) => t.members.map((m) => m.url))).toEqual(expectedGroups());
    expect(templates.map((t) => t.id)).toEqual(['t1', 't2', 't3', 't4', 't5', 't6', 't7']);
    expect(templates[1]?.patterns).toEqual(['/products/:n']);
  });

  it('records how close each page is to its template’s first page', () => {
    const products = groupByTemplate(SITE_PAGES)[1];
    expect(products?.members[0]).toEqual({ url: 'https://shop.test/products/1', similarity: 1 });
    // 12 reviews instead of 1: the same skeleton once repeated items count once.
    expect(products?.members[1]?.similarity).toBe(1);
    // The sale badge is one extra element.
    expect(products?.members[2]?.similarity).toBeGreaterThan(0.9);
    expect(products?.members[2]?.similarity).toBeLessThan(1);
  });

  it('needs a shared URL pattern to group pages that are only somewhat alike', () => {
    // The two blog posts are alike (0.59) but not alike enough (0.7) without /blog/:slug.
    const plans = SITE_PAGES.find((p) => p.url.endsWith('/blog/2026-plans')) as PageShape;
    const renamed = { ...plans, url: 'https://shop.test/news' };
    const others = SITE_PAGES.filter((p) => p !== plans);
    const groups = groupByTemplate([...others, renamed]).map((t) => t.members.map((m) => m.url));
    expect(groups).toContainEqual(['https://shop.test/blog/hello-world-again']);
    expect(groups).toContainEqual(['https://shop.test/news']);
  });

  it('gives little weight to the header, navigation and footer every page shares', () => {
    // Two different pages in the same heavy site chrome still differ.
    const a = { url: 'https://a.test/a', skeleton: page(h('h1'), h('table', h('tr', h('td')))) };
    const b = { url: 'https://a.test/b', skeleton: page(h('h1'), h('form', h('input'))) };
    const c = { url: 'https://a.test/c', skeleton: page(h('h1'), h('table', h('tr', h('td')))) };
    expect(groupByTemplate([a, b, c]).map((t) => t.members.map((m) => m.url))).toEqual([
      [a.url, c.url],
      [b.url],
    ]);
  });

  it('groups pages that did not load by an identical variable URL pattern only', () => {
    const templates = groupByTemplate([
      { url: 'https://a.test/item/1' },
      { url: 'https://a.test/item/2' },
      { url: 'https://a.test/about' },
      { url: 'https://a.test/team' },
    ]);
    expect(templates.map((t) => t.members.map((m) => m.url))).toEqual([
      ['https://a.test/item/1', 'https://a.test/item/2'],
      ['https://a.test/about'],
      ['https://a.test/team'],
    ]);
    expect(templates[0]?.members[1]).toEqual({
      url: 'https://a.test/item/2',
      similarity: 1,
      byUrlOnly: true,
    });
  });

  it('keeps pages of a site with one main template together over a small difference', () => {
    // Nearly every page is a product page, so the product layout is on 90% of the pages.
    const shop = Array.from({ length: 9 }, (_, i) => ({
      url: `https://a.test/p/${i}`,
      skeleton: page(h('h1'), h('img'), h('form', h('select'), h('button'))),
    }));
    const badge = {
      url: 'https://a.test/special',
      skeleton: page(h('span'), h('h1'), h('img'), h('form', h('select'), h('button'))),
    };
    expect(groupByTemplate([...shop, badge])).toHaveLength(1);
  });

  it('is deterministic and ignores repeated URLs', () => {
    const twice = [...SITE_PAGES, ...SITE_PAGES];
    expect(groupByTemplate(twice)).toEqual(groupByTemplate(SITE_PAGES));
  });
});
