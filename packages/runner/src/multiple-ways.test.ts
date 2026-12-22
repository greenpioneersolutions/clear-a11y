import { createFinding } from '@clear-a11y/core';
import {
  toConsistencyView,
  type ConsistencyControl,
  type ConsistencyNav,
  type PageConsistencyView,
} from './consistency.js';
import {
  homeOf,
  isSiteMapLink,
  linkedSet,
  LOOKED_FOR,
  MIN_PAGES,
  multipleWaysFindings,
  multipleWaysMissingRule,
  multipleWaysPass,
  processStepOf,
  searchOf,
  sharedLinks,
  siteLinksOf,
  type PageWayMarkers,
} from './multiple-ways.js';
import { allRules } from './rules.js';

const SITE = 'https://help.test';

/** A link in the page's main content (`/path` resolves against SITE). */
const a = (path: string, name = path, selector = `a[href="${path}"]`): ConsistencyControl => ({
  key: path.startsWith('/') ? `${SITE}${path}` : path,
  name,
  selector,
  repeatedPart: false,
  rendered: true,
  slot: 'main',
});

const nav = (...paths: string[]): ConsistencyNav => ({
  selector: '#site-nav',
  label: 'Main',
  links: paths.map((p) => ({ key: `${SITE}${p}`, name: p.slice(1) || 'Home' })),
});

const page = (
  path: string,
  controls: ConsistencyControl[] = [],
  extra: { navs?: ConsistencyNav[]; ways?: Partial<PageWayMarkers> } = {},
): PageConsistencyView => ({
  url: `${SITE}${path}`,
  viewport: 'desktop',
  controls,
  navs: extra.navs ?? [],
  ...(extra.ways ? { ways: { title: '', heading: '', ...extra.ways } } : {}),
});

/** The seeded barrier: three help pages joined only by a chain of "Next" links. */
const chain = (): PageConsistencyView[] => [
  page('/help/delivery.html', [a('/help/returns.html', 'Next: Returns')]),
  page('/help/index.html', [a('/help/delivery.html', 'Next: Delivery')]),
  page('/help/returns.html', [a('/help/index.html', 'Back to the help centre')]),
];

describe('multipleWaysMissingRule', () => {
  it('is a needs-review 2.4.5 rule of the runner, registered with the other rules', () => {
    expect(multipleWaysMissingRule).toMatchObject({
      id: 'at/multiple-ways-missing',
      engine: 'runner',
      wcag: ['2.4.5'],
      tier: 'needs-review',
    });
    expect(allRules().map((r) => r.id)).toContain('at/multiple-ways-missing');
  });
});

describe('processStepOf', () => {
  it('takes the page reader marker first', () => {
    expect(processStepOf(page('/apply', [], { ways: { step: 'aria-current="step"' } }))).toBe(
      'aria-current="step"',
    );
  });

  it('recognises checkout, payment and confirmation addresses', () => {
    for (const path of ['/checkout', '/checkout.html', '/shop/payment/card', '/order/thank-you'])
      expect(processStepOf(page(path)), path).toMatch(/^the address /);
    for (const path of ['/help/delivery.html', '/payments-guide-for-teams', '/reviews'])
      expect(processStepOf(page(path)), path).toBeUndefined();
  });

  it('recognises a heading or title that names a step or its result', () => {
    expect(processStepOf(page('/r', [], { ways: { heading: 'Review your order' } }))).toBe(
      'the main heading "Review your order"',
    );
    expect(
      processStepOf(page('/p', [], { ways: { heading: 'Thank you, your order is placed' } })),
    ).toMatch(/main heading/);
    expect(processStepOf(page('/c', [], { ways: { title: 'Checkout – Shop' } }))).toMatch(
      /^the title/,
    );
    expect(processStepOf(page('/d', [], { ways: { heading: 'Delivery' } }))).toBeUndefined();
  });

  it('stays linear on long adversarial addresses and headings', () => {
    const t = Date.now();
    processStepOf(
      page(`/${'step-'.repeat(20_000)}x`, [], { ways: { heading: 'check '.repeat(50_000) } }),
    );
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe('siteLinksOf', () => {
  it('lists documents of the same site from links and navigations, without fragments', () => {
    const p = page(
      '/help/index.html',
      [
        a('/help/delivery.html#times'),
        a('https://other.test/x'),
        a('#top'),
        a('mailto:help@help.test'),
      ],
      { navs: [nav('/', '/help/returns.html')] },
    );
    expect([...siteLinksOf(p)]).toEqual([
      `${SITE}/help/delivery.html`,
      `${SITE}/`,
      `${SITE}/help/returns.html`,
    ]);
  });
});

describe('isSiteMapLink and searchOf', () => {
  it('finds site map and A–Z links by name or address, not XML sitemaps', () => {
    expect(isSiteMapLink({ key: `${SITE}/x`, name: 'Site map' })).toBe(true);
    expect(isSiteMapLink({ key: `${SITE}/x`, name: 'A–Z' })).toBe(true);
    expect(isSiteMapLink({ key: `${SITE}/x`, name: 'Services A to Z' })).toBe(true);
    expect(isSiteMapLink({ key: `${SITE}/sitemap`, name: 'All topics' })).toBe(true);
    expect(isSiteMapLink({ key: `${SITE}/sitemap.xml`, name: 'XML' })).toBe(false);
    expect(isSiteMapLink({ key: `${SITE}/plans`, name: 'Plan a zoo trip' })).toBe(false);
  });

  it('finds a search landmark or field, a Search control, or a link to a search page', () => {
    expect(searchOf(page('/', [], { ways: { search: '#site-search' } }))).toBe('#site-search');
    expect(searchOf(page('/', [{ ...a('/x'), key: undefined, name: 'Search' }]))).toBe(
      'a[href="/x"]',
    );
    expect(searchOf(page('/', [a('/search?q=', 'Find')]))).toBe('a[href="/search?q="]');
    expect(searchOf(page('/', [a('/research', 'Our research')]))).toBeUndefined();
  });

  it('stays linear on long adversarial names and addresses', () => {
    const t = Date.now();
    isSiteMapLink({ key: `${SITE}/${'sitemap-'.repeat(20_000)}`, name: 'a z '.repeat(50_000) });
    searchOf(page('/', [a(`/${'search/'.repeat(20_000)}`, 'search '.repeat(50_000))]));
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe('linkedSet, sharedLinks and homeOf', () => {
  it('keeps the largest group of pages that link to each other', () => {
    const pages = [...chain(), page('/other/a.html', [a('/other/b.html')]), page('/other/b.html')];
    expect(linkedSet(pages).map((p) => p.url)).toEqual(chain().map((p) => p.url));
  });

  it('gives no set for pages that never link to each other', () => {
    expect(linkedSet([page('/a.html'), page('/b.html'), page('/c.html')])).toEqual([]);
  });

  it('lists documents linked from at least half the pages (and at least two)', () => {
    const menu = nav('/help/index.html', '/help/delivery.html', '/help/sitemap.html');
    const pages = [
      page('/help/a.html', [], { navs: [menu] }),
      page('/help/b.html', [], { navs: [menu] }),
    ];
    expect(sharedLinks(pages)).toHaveLength(3);
    expect(sharedLinks(chain())).toEqual([]);
  });

  it('picks the page closest to the site root, then the first scanned', () => {
    expect(homeOf(chain())?.url).toBe(`${SITE}/help/index.html`);
    expect(homeOf([page('/a/b.html'), page('/a/c.html')])?.url).toBe(`${SITE}/a/b.html`);
  });
});

describe('multipleWaysFindings', () => {
  it('asks once, on the page closest to the root, when linked pages offer no second way', () => {
    const [f, ...rest] = multipleWaysFindings(chain());
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'at/multiple-ways-missing',
      wcag: ['2.4.5'],
      tier: 'needs-review',
      engine: 'runner',
      page: { url: `${SITE}/help/index.html`, state: 'default', viewport: 'desktop' },
      target: { selector: 'html' },
    });
    expect(f?.question).toMatch(/\?$/);
    expect(f?.message).toContain('https://www.w3.org/WAI/WCAG22/Understanding/multiple-ways.html');
    expect(f?.evidence.data).toMatchObject({
      pages: chain().map((p) => p.url),
      lookedFor: LOOKED_FOR,
      sharedLinks: [],
      minPages: MIN_PAGES,
    });
    expect(f?.evidence.data?.['lookedFor']).toHaveLength(3);
  });

  it('is silent with a shared navigation block, a search or a site map link', () => {
    const menu = nav('/help/index.html', '/help/delivery.html', '/help/returns.html');
    expect(multipleWaysFindings(chain().map((p) => ({ ...p, navs: [menu] })))).toEqual([]);
    const withSearch = chain();
    withSearch[2] = {
      ...(withSearch[2] as PageConsistencyView),
      ways: { search: 'search', title: '', heading: '' },
    };
    expect(multipleWaysFindings(withSearch)).toEqual([]);
    const withMap = chain();
    (withMap[0] as PageConsistencyView).controls.push(a('/help/sitemap.html', 'Site map'));
    expect(multipleWaysFindings(withMap)).toEqual([]);
  });

  it(`needs ${MIN_PAGES} linked pages of one site`, () => {
    const two = [
      page('/help/index.html', [a('/help/delivery.html')]),
      page('/help/delivery.html', [a('/help/index.html')]),
    ];
    expect(multipleWaysFindings(two)).toEqual([]);
    expect(multipleWaysFindings([chain()[0] as PageConsistencyView])).toEqual([]);
    // Three pages of three sites are not a set.
    expect(
      multipleWaysFindings(
        ['https://a.test/', 'https://b.test/', 'https://c.test/'].map((url) => ({
          ...page('/'),
          url,
        })),
      ),
    ).toEqual([]);
  });

  it('leaves out pages that are a step in, or the result of, a process', () => {
    const checkout = [
      page('/shop/checkout.html', [a('/shop/review.html', 'Continue')]),
      page('/shop/review.html', [a('/shop/checkout.html', 'Change')], {
        ways: { heading: 'Review your order' },
      }),
      page('/shop/placed.html', [], { ways: { heading: 'Thank you, your order is placed' } }),
    ];
    expect(multipleWaysFindings(checkout)).toEqual([]);
    // A process page among a set doesn't count toward it, and is listed in the evidence.
    const mixed = [
      ...chain(),
      page('/help/step2', [a('/help/index.html')], { ways: { step: '"Step 2 of 3"' } }),
    ];
    const [f] = multipleWaysFindings(mixed);
    expect(f?.evidence.data?.['pages']).toHaveLength(3);
    expect(f?.evidence.data?.['processPages']).toEqual([
      { url: `${SITE}/help/step2`, reason: '"Step 2 of 3"' },
    ]);
  });

  it('judges each site of a scan on its own', () => {
    const other = chain().map((p) => ({
      ...p,
      url: p.url.replace(SITE, 'https://docs.test'),
      controls: p.controls.map((c) => ({ ...c, key: c.key?.replace(SITE, 'https://docs.test') })),
    }));
    const found = multipleWaysFindings([...chain(), ...other]);
    expect(found.map((f) => f.page.url)).toEqual([
      `${SITE}/help/index.html`,
      'https://docs.test/help/index.html',
    ]);
  });
});

describe('multipleWaysPass', () => {
  it('keeps the findings it is given and adds the question after them', () => {
    const earlier = createFinding({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 0.95,
      engine: 'engine-static',
      page: { url: `${SITE}/help/index.html` },
      target: { selector: 'img' },
      message: 'Image has no alt.',
    });
    expect(multipleWaysPass([earlier], chain()).map((f) => f.ruleId)).toEqual([
      'static/image-alt',
      'at/multiple-ways-missing',
    ]);
    expect(multipleWaysPass([earlier], [])).toEqual([earlier]);
  });
});

describe('toConsistencyView with markers', () => {
  it('keeps the 2.4.5 markers, cut to size', () => {
    const v = toConsistencyView(`${SITE}/`, 'desktop', {
      controls: [],
      navs: [],
      ways: {
        search: '#q',
        step: `"${'Step 1 of 3 '.repeat(40)}"`,
        title: ' Help ',
        heading: 'Help\n centre',
      },
    });
    expect(v.ways).toMatchObject({ search: '#q', title: 'Help', heading: 'Help centre' });
    expect(v.ways?.step?.length).toBeLessThanOrEqual(120);
    expect(
      toConsistencyView(`${SITE}/`, 'desktop', { controls: [], navs: [] }).ways,
    ).toBeUndefined();
  });
});
