import { createFinding, type Finding } from '@clear-a11y/core';
import type { PageTitleView } from '../page-titles.js';
import type { PageConsistencyView } from '../consistency.js';
import type { PageFormView } from '../form-journey.js';
import { applyConsistencyPass, applySitePasses, pageSets } from './page-sets.js';

const BASE = 'http://127.0.0.1:4173/';

const siteNameOnly = (page: string): Finding =>
  createFinding({
    ruleId: 'at/page-title-site-name-only',
    wcag: ['2.4.2'],
    tier: 'needs-review',
    confidence: 0.6,
    engine: 'engine-at',
    page: { url: `${BASE}${page}` },
    target: { selector: 'title' },
    message: 'Only the site name.',
    question: 'Does the title say what this page is?',
    evidence: { data: { title: 'Northwind Gardens' } },
  });

const view = (page: string, title: string, heading: string): PageTitleView => ({
  url: `${BASE}${page}`,
  viewport: 'desktop',
  title,
  heading,
});

describe('pageSets', () => {
  it('groups pages in a folder inside an area, in order, and leaves flat pages out', () => {
    const sets = pageSets([
      { page: 'at/page-title-default.html' },
      { page: 'at/page-title-duplicate/delivery.html' },
      { page: 'at/page-title-duplicate/index.html' },
      { page: 'wcag/3-2-3-consistent-navigation/index.html' },
      { page: 'blank.html' },
    ]);
    expect([...sets]).toEqual([
      [
        'at/page-title-duplicate',
        ['at/page-title-duplicate/delivery.html', 'at/page-title-duplicate/index.html'],
      ],
      ['wcag/3-2-3-consistent-navigation', ['wcag/3-2-3-consistent-navigation/index.html']],
    ]);
  });
});

describe('applySitePasses', () => {
  const set = [
    { page: 'at/set/delivery.html' },
    { page: 'at/set/index.html' },
    { page: 'at/set/returns.html' },
  ];

  it('adds the duplicate-title question to the first page of a set', () => {
    const views = new Map([
      ['at/set/delivery.html', [view('at/set/delivery.html', 'Help', 'Delivery')]],
      ['at/set/index.html', [view('at/set/index.html', 'Help centre', 'Help centre')]],
      ['at/set/returns.html', [view('at/set/returns.html', 'Help', 'Returns')]],
    ]);
    const byPage = new Map<string, Finding[]>(set.map((p) => [p.page, []]));
    const out = applySitePasses(byPage, set, views, BASE);
    expect(out.get('at/set/delivery.html')?.map((f) => f.ruleId)).toEqual([
      'at/page-title-duplicate',
    ]);
    expect(out.get('at/set/index.html')).toEqual([]);
    expect(out.get('at/set/returns.html')).toEqual([]);
  });

  it('asks about a title unlike the links to its page from the other pages of a set', () => {
    const nav = (from: string) => ({
      url: `${BASE}${from}`,
      links: [
        { href: `${BASE}at/set/index.html`, text: 'Help centre' },
        { href: `${BASE}at/set/delivery.html`, text: 'Delivery' },
        { href: `${BASE}at/set/returns.html`, text: 'Returns and refunds' },
      ],
    });
    const views = new Map([
      ['at/set/delivery.html', [view('at/set/delivery.html', 'Delivery', 'Delivery')]],
      ['at/set/index.html', [view('at/set/index.html', 'Help centre', 'Help centre')]],
      ['at/set/returns.html', [view('at/set/returns.html', 'Our promise', 'Returns and refunds')]],
    ]);
    const links = new Map(set.map((p) => [p.page, [nav(p.page)]]));
    const byPage = new Map<string, Finding[]>(set.map((p) => [p.page, []]));
    const out = applySitePasses(byPage, set, views, BASE, new Map(), links);
    expect(out.get('at/set/returns.html')?.map((f) => f.ruleId)).toEqual([
      'at/page-title-unlike-links',
    ]);
    expect(out.get('at/set/delivery.html')).toEqual([]);
    expect(out.get('at/set/index.html')).toEqual([]);
  });

  it('names the headings of the pages a set links to in a same-name link question', () => {
    const sameName = createFinding({
      ruleId: 'at/link-same-name-different-destination',
      wcag: ['2.4.4'],
      tier: 'needs-review',
      confidence: 0.5,
      engine: 'engine-at',
      page: { url: `${BASE}at/set/index.html` },
      target: { selector: '#contact-1', role: 'link', name: 'Contact us' },
      message:
        '2 links are all named "Contact us", have the same context, and go to 2 different URLs.',
      question: 'Do the 2 links named "Contact us" lead to pages that serve the same purpose?',
      evidence: {
        data: {
          linkText: 'Contact us',
          destinations: [`${BASE}at/set/delivery.html`, `${BASE}at/set/returns.html`],
          links: ['#contact-1', '#contact-2'],
        },
      },
    });
    const views = new Map([
      ['at/set/delivery.html', [view('at/set/delivery.html', 'Delivery', 'Delivery')]],
      ['at/set/index.html', [view('at/set/index.html', 'Help centre', 'Help centre')]],
      ['at/set/returns.html', [view('at/set/returns.html', 'Returns', 'Returns')]],
    ]);
    const byPage = new Map<string, Finding[]>([
      ['at/set/delivery.html', []],
      ['at/set/index.html', [sameName]],
      ['at/set/returns.html', []],
    ]);
    const out = applySitePasses(byPage, set, views, BASE);
    const [question] = out.get('at/set/index.html') ?? [];
    expect(question?.ruleId).toBe('at/link-same-name-different-destination');
    expect(question?.question).toContain('Delivery');
    expect(question?.question).toContain('Returns');
    expect(question?.evidence.data?.['destinationPages']).toHaveLength(2);
  });

  it('moves a question repeated across a set onto its first page', () => {
    const byPage = new Map<string, Finding[]>([
      ['at/set/delivery.html', [siteNameOnly('at/set/delivery.html')]],
      ['at/set/index.html', []],
      ['at/set/returns.html', [siteNameOnly('at/set/returns.html')]],
    ]);
    const out = applySitePasses(byPage, set, new Map(), BASE);
    expect(out.get('at/set/delivery.html')).toHaveLength(1);
    expect(out.get('at/set/returns.html')).toEqual([]);
    // The input map is not changed.
    expect(byPage.get('at/set/returns.html')).toHaveLength(1);
  });

  it('leaves pages outside sets as they are', () => {
    const flat = [{ page: 'at/a.html' }, { page: 'at/b.html' }];
    const byPage = new Map<string, Finding[]>([
      ['at/a.html', [siteNameOnly('at/a.html')]],
      ['at/b.html', [siteNameOnly('at/b.html')]],
    ]);
    const out = applySitePasses(byPage, flat, new Map(), BASE);
    expect(out.get('at/a.html')).toHaveLength(1);
    expect(out.get('at/b.html')).toHaveLength(1);
  });

  it('reports navigation in a different order on the page of a set that has it', () => {
    const views = new Map(
      set.map((p, i) => [p.page, [consistencyView(p.page, i === 2 ? [2, 0, 1] : [0, 1, 2])]]),
    );
    const byPage = new Map<string, Finding[]>(set.map((p) => [p.page, []]));
    const out = applySitePasses(byPage, set, new Map(), BASE, new Map(), new Map(), views);
    expect(out.get('at/set/returns.html')?.map((f) => f.ruleId)).toEqual([
      'at/navigation-order-inconsistent',
    ]);
    expect(out.get('at/set/delivery.html')).toEqual([]);
    expect(out.get('at/set/index.html')).toEqual([]);
  });
});

/** A page whose main navigation lists the set's three pages in the given order. */
const consistencyView = (page: string, order: readonly number[]): PageConsistencyView => {
  const pages = ['delivery', 'index', 'returns'];
  return {
    url: `${BASE}${page}`,
    viewport: 'desktop',
    controls: [],
    navs: [
      {
        selector: '#site-nav',
        label: 'Main',
        links: order.map((i) => ({
          key: `${BASE}at/set/${pages[i]}.html`,
          name: pages[i] ?? '',
        })),
      },
    ],
  };
};

describe('applySitePasses and 2.4.5', () => {
  const chain = [
    { page: 'wcag/2-4-5-multiple-ways/delivery.html' },
    { page: 'wcag/2-4-5-multiple-ways/index.html' },
    { page: 'wcag/2-4-5-multiple-ways/returns.html' },
  ];
  /** A page with one link in its content, as the page reader keys it (`documentKey`). */
  const linking = (page: string, to: string): PageConsistencyView => ({
    url: `${BASE}${page}`,
    viewport: 'desktop',
    navs: [],
    controls: [
      {
        key: `${BASE}wcag/2-4-5-multiple-ways${to}`,
        name: 'Next',
        selector: 'main a',
        repeatedPart: false,
        rendered: true,
        slot: 'main',
      },
    ],
  });

  it('asks about a set joined only by a chain of links, on the page closest to the root', () => {
    const [delivery, index, returns] = chain.map((p) => p.page) as [string, string, string];
    // delivery -> returns -> index (the folder, as `documentKey` keys index.html) -> delivery.
    const views = new Map([
      [delivery, [linking(delivery, '/returns.html')]],
      [index, [linking(index, '/delivery.html')]],
      [returns, [linking(returns, '')]],
    ]);
    const byPage = new Map<string, Finding[]>(chain.map((p) => [p.page, []]));
    const out = applySitePasses(byPage, chain, new Map(), BASE, new Map(), new Map(), views);
    expect(out.get('wcag/2-4-5-multiple-ways/index.html')?.map((f) => f.ruleId)).toEqual([
      'at/multiple-ways-missing',
    ]);
    expect(out.get('wcag/2-4-5-multiple-ways/delivery.html')).toEqual([]);
    expect(out.get('wcag/2-4-5-multiple-ways/returns.html')).toEqual([]);
  });
});

describe('applySitePasses and the journey checks (3.3.7, 3.3.4)', () => {
  const set = [
    { page: 'wcag/3-3-4-error-prevention/checkout.html' },
    { page: 'wcag/3-3-4-error-prevention/placed.html' },
  ];
  const formView = (page: string, over: Partial<PageFormView> = {}): PageFormView => ({
    url: `${BASE}${page}`,
    viewport: 'desktop',
    state: 'default',
    title: '',
    heading: '',
    forms: [],
    controls: [],
    ...over,
  });

  it('asks on the page whose form pays straight into a result page with no undo', () => {
    const [checkout, placed] = set.map((p) => p.page) as [string, string];
    const forms = new Map([
      [
        checkout,
        [
          formView(checkout, {
            heading: 'Checkout',
            forms: [
              {
                selector: '#checkout',
                action: `${BASE}${placed}`,
                search: false,
                fields: [],
                controls: [{ selector: '#pay-now', kind: 'submit', name: 'Pay £184.00 now' }],
                text: 'Pay £184.00 now',
              },
            ],
          }),
        ],
      ],
      [placed, [formView(placed, { heading: 'Thank you, your order is placed' })]],
    ]);
    const byPage = new Map<string, Finding[]>(set.map((p) => [p.page, []]));
    const out = applySitePasses(
      byPage,
      set,
      new Map(),
      BASE,
      new Map(),
      new Map(),
      new Map(),
      forms,
    );
    expect(out.get(checkout)?.map((f) => [f.ruleId, f.target.selector])).toEqual([
      ['states/error-prevention-missing', '#pay-now'],
    ]);
    expect(out.get(placed)).toEqual([]);
  });
});

describe('applyConsistencyPass', () => {
  const site = [
    { page: 'WAI/demos/bad/before/home.html' },
    { page: 'WAI/demos/bad/before/news.html' },
    { page: 'WAI/demos/bad/after/home.html' },
  ];
  const finding = (page: string): Finding =>
    createFinding({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 0.95,
      engine: 'engine-static',
      page: { url: `${BASE}${page}` },
      target: { selector: 'img' },
      message: 'Image has no alt.',
    });

  it('adds only the consistency findings of each set, keeping the other findings', () => {
    const unnamed = (page: string): PageConsistencyView => ({
      url: `${BASE}${page}`,
      viewport: 'desktop',
      navs: [],
      controls: [
        {
          icon: `${BASE}WAI/demos/bad/before/img/nav_home.gif`,
          name: '',
          selector: '#home > a',
          repeatedPart: false,
          rendered: true,
          slot: 'page',
        },
      ],
    });
    const views = new Map(site.map((p) => [p.page, [unnamed(p.page)]]));
    const byPage = new Map<string, Finding[]>(site.map((p) => [p.page, [finding(p.page)]]));
    const out = applyConsistencyPass(byPage, site, views, BASE);
    const rules = (page: string) => out.get(page)?.map((f) => f.ruleId);
    expect(rules('WAI/demos/bad/before/home.html')).toEqual([
      'static/image-alt',
      'at/repeated-control-unnamed',
    ]);
    expect(rules('WAI/demos/bad/before/news.html')).toEqual([
      'static/image-alt',
      'at/repeated-control-unnamed',
    ]);
    // The after/ folder is another set, with one page here: nothing to compare.
    expect(rules('WAI/demos/bad/after/home.html')).toEqual(['static/image-alt']);
    expect(byPage.get('WAI/demos/bad/before/home.html')).toHaveLength(1);
  });
});
