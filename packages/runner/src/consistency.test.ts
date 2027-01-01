import { createFinding, type Finding } from '@clear-a11y/core';
import {
  compareHelp,
  consistencyCheckEnabled,
  consistencyRules,
  helpItems,
  helpOrderFindings,
  identificationFindings,
  isHelp,
  linkKey,
  MAX_FINDINGS_PER_PAGE,
  nameWords,
  namesConsistent,
  navigationOrderFindings,
  outliers,
  phoneMentions,
  sameNavigation,
  sameRelativeOrder,
  siteConsistencyPass,
  sitesOf,
  toConsistencyView,
  unnamedFindings,
  type ConsistencyControl,
  type ConsistencyNav,
  type PageConsistencyView,
  type PhoneMention,
  type RawLink,
} from './consistency.js';

const SITE = 'https://shop.test';

const link = (href: string, extra: Partial<RawLink> = {}): RawLink => ({
  href: href.startsWith('/') ? `${SITE}${href}` : href,
  sameDocument: false,
  localTarget: false,
  ...extra,
});

const control = (c: Partial<ConsistencyControl> & { name: string }): ConsistencyControl => ({
  selector: '#c',
  repeatedPart: true,
  rendered: true,
  slot: 'before-main',
  ...c,
});

const nav = (keys: readonly string[], selector = '#site-nav'): ConsistencyNav => ({
  selector,
  label: 'Main',
  links: keys.map((k) => ({ key: `${SITE}${k}`, name: k.replace('/', '') || 'Home' })),
});

const view = (
  path: string,
  parts: {
    controls?: ConsistencyControl[];
    navs?: ConsistencyNav[];
    lang?: string;
    phones?: PhoneMention[];
  } = {},
): PageConsistencyView => ({
  url: `${SITE}${path}`,
  viewport: 'desktop',
  controls: parts.controls ?? [],
  navs: parts.navs ?? [],
  ...(parts.lang ? { lang: parts.lang } : {}),
  ...(parts.phones ? { phones: parts.phones } : {}),
});

const MENU = ['/', '/shoes', '/clothing', '/sale', '/stores'];

describe('consistency rules', () => {
  it('are runner rules that are never violations, for 3.2.3, 3.2.4 and 3.2.6', () => {
    expect(consistencyRules.map((r) => r.id)).toEqual([
      'at/navigation-order-inconsistent',
      'at/identification-inconsistent',
      'at/icon-name-inconsistent',
      'at/repeated-control-unnamed',
      'at/help-order-inconsistent',
    ]);
    for (const r of consistencyRules) {
      expect(r.engine).toBe('runner');
      expect(r.tier).not.toBe('violation');
    }
    expect([...new Set(consistencyRules.flatMap((r) => r.wcag))].sort()).toEqual([
      '3.2.3',
      '3.2.4',
      '3.2.6',
    ]);
  });

  it('run when engine-at runs', () => {
    expect(consistencyCheckEnabled([{ name: 'engine-at' }])).toBe(true);
    expect(consistencyCheckEnabled([{ name: 'engine-static' }])).toBe(false);
  });
});

describe('linkKey', () => {
  it('keys a link by the document it opens and its fragment', () => {
    expect(linkKey(link('/basket/'))).toBe(`${SITE}/basket`);
    expect(linkKey(link('/basket/index.html?utm_source=x'))).toBe(`${SITE}/basket`);
    expect(linkKey(link('/help#returns'))).toBe(`${SITE}/help#returns`);
  });

  it('keys a same-page link by its fragment, unless it points into the page content', () => {
    expect(linkKey(link('/products#basket', { sameDocument: true }))).toBe('#basket');
    expect(
      linkKey(link('/products#reviews', { sameDocument: true, localTarget: true })),
    ).toBeUndefined();
    expect(linkKey(link('/products#', { sameDocument: true }))).toBeUndefined();
  });

  it('keys phone and email links by number and address, and drops script links', () => {
    expect(linkKey(link('tel:+44 (0)20 7946 0000'))).toBe('tel:+4402079460000');
    expect(linkKey(link('mailto:Help@Shop.test?subject=Hi'))).toBe('mailto:help@shop.test');
    expect(linkKey(link("javascript:location.href='home.html'"))).toBeUndefined();
    expect(linkKey(link('data:text/html,hi'))).toBeUndefined();
    expect(linkKey(link('vbscript:msgbox'))).toBeUndefined();
  });

  it('handles a long adversarial address quickly', () => {
    const started = Date.now();
    expect(linkKey(link(`tel:${'1 '.repeat(50_000)}x`))).toMatch(/^tel:1+$/);
    linkKey(link(`/a${'#'.repeat(50_000)}`));
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('toConsistencyView', () => {
  it('keys links, clips names and keeps each navigation link once', () => {
    const v = toConsistencyView(`${SITE}/`, 'desktop', {
      controls: [
        {
          link: link('/basket'),
          name: '  Basket \n (2 items) ',
          selector: '#basket',
          repeatedPart: true,
          rendered: true,
          slot: 'before-main',
        },
        {
          icon: `${SITE}/search.svg`,
          name: 'Search',
          selector: '#search',
          repeatedPart: true,
          rendered: true,
          slot: 'before-main',
        },
      ],
      navs: [
        {
          selector: '#site-nav',
          label: 'Main',
          links: [
            { link: link('/'), name: 'Logo' },
            { link: link('/'), name: 'Home' },
            { link: link('/shoes'), name: 'Shoes' },
            { link: link('javascript:void(0)'), name: 'Menu' },
          ],
        },
      ],
    });
    expect(v.controls).toEqual([
      expect.objectContaining({ key: `${SITE}/basket`, name: 'Basket (2 items)' }),
      expect.objectContaining({ icon: `${SITE}/search.svg`, name: 'Search' }),
    ]);
    expect(v.controls[1]).not.toHaveProperty('key');
    expect(v.navs[0]?.links).toEqual([
      { key: `${SITE}/`, name: 'Logo' },
      { key: `${SITE}/shoes`, name: 'Shoes' },
    ]);
    expect(v).not.toHaveProperty('lang');
    expect(v).not.toHaveProperty('phones');
  });

  it("keeps the page's language and the phone numbers in its texts", () => {
    const v = toConsistencyView(`${SITE}/`, 'desktop', {
      controls: [],
      navs: [],
      lang: ' DE-de ',
      texts: [
        { text: 'Rechnung 2024-0012345', selector: '#invoice', slot: 'after-main', before: 3 },
        { text: 'Hotline: +49 30 1234567', selector: '#hotline', slot: 'before-main', before: 0 },
      ],
    });
    expect(v.lang).toBe('de-de');
    expect(v.phones).toEqual([
      {
        key: 'tel:+49301234567',
        name: '+49 30 1234567',
        selector: '#hotline',
        slot: 'before-main',
        before: 0,
      },
    ]);
  });
});

describe('phoneMentions', () => {
  it('reads the numbers of each text in page order, at most twenty', () => {
    const text = (t: string, before: number) => ({
      text: t,
      selector: '#t',
      slot: 'after-main' as const,
      before,
    });
    expect(
      phoneMentions([text('0800 123 4567', 2), text('+49 30 1234567', 1)]).map((p) => p.key),
    ).toEqual(['tel:+49301234567', 'tel:08001234567']);
    expect(
      phoneMentions([
        text('030 1234567, '.repeat(10), 0),
        text('030 7654321, '.repeat(10), 1),
        text('030 1111111, '.repeat(10), 2),
      ]),
    ).toHaveLength(20);
  });
});

describe('names', () => {
  it('compares words, without case, punctuation or numbers', () => {
    expect(nameWords('Basket (2 items)')).toEqual(['basket', 'items']);
    expect(namesConsistent('Basket (2 items)', 'basket (0 items)')).toBe(true);
    expect(namesConsistent('Home', 'Home page')).toBe(true);
    expect(namesConsistent('Help', 'Help (current page)')).toBe(true);
    expect(namesConsistent('Basket (2 items)', 'Your bag (2 items)')).toBe(false);
    expect(namesConsistent('Search', 'Find')).toBe(false);
  });

  it('handles a long adversarial name quickly', () => {
    const started = Date.now();
    nameWords(`${'a-'.repeat(100_000)}!`);
    namesConsistent('x '.repeat(100_000), 'y '.repeat(100_000));
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('outliers', () => {
  const same = (a: number, b: number) => a % 10 === b % 10;
  it('reports the units outside the largest group, against its first unit', () => {
    expect(outliers([1, 11, 2, 21], same)).toEqual([{ unit: 2, reference: 1, agreeing: 3 }]);
    expect(outliers([2, 1, 11], same)).toEqual([{ unit: 2, reference: 1, agreeing: 2 }]);
  });

  it('breaks a tie for the earliest unit, and reports nothing when all agree', () => {
    expect(outliers([1, 2], same)).toEqual([{ unit: 2, reference: 1, agreeing: 1 }]);
    expect(outliers([1, 11, 21], same)).toEqual([]);
    expect(outliers([1], same)).toEqual([]);
  });

  it('leaves out units with nothing to compare', () => {
    const agree = (a: number, b: number) => (a < 0 || b < 0 ? undefined : same(a, b));
    expect(outliers([1, -5, 2], agree)).toEqual([{ unit: 2, reference: 1, agreeing: 1 }]);
  });
});

describe('sitesOf', () => {
  it('groups views by origin, one per page, and drops single pages', () => {
    const sites = sitesOf([
      view('/'),
      view('/index.html'),
      view('/shoes?page=2'),
      { ...view('/'), url: 'https://other.test/' },
    ]);
    expect(sites.map((s) => s.map((v) => v.url))).toEqual([[`${SITE}/`, `${SITE}/shoes?page=2`]]);
  });
});

describe('3.2.3 navigation order', () => {
  it('matches navigations that share enough links, and compares their order', () => {
    expect(sameNavigation(nav(MENU), nav([...MENU].reverse()))).toBe(true);
    // A breadcrumb shares too few links with the menu to be the same navigation.
    expect(sameNavigation(nav(MENU), nav(['/', '/shoes']))).toBe(false);
    expect(sameRelativeOrder(nav(MENU), nav(['/', '/clothing', '/sale']))).toBe(true);
    expect(sameRelativeOrder(nav(MENU), nav(['/', '/sale', '/clothing']))).toBe(false);
  });

  it('reports the page whose navigation is in a different order', () => {
    const odd = ['/shoes', '/', '/clothing', '/sale', '/stores'];
    const findings = navigationOrderFindings([
      view('/', { navs: [nav(MENU)] }),
      view('/shoes', { navs: [nav(odd)] }),
      view('/sale', { navs: [nav(MENU)] }),
    ]);
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f).toMatchObject({
      ruleId: 'at/navigation-order-inconsistent',
      wcag: ['3.2.3'],
      tier: 'likely',
      engine: 'runner',
      page: { url: `${SITE}/shoes`, state: 'default', viewport: 'desktop' },
      target: { selector: '#site-nav', role: 'navigation', name: 'Main' },
    });
    expect(f?.evidence.data).toMatchObject({
      order: ['shoes', 'Home', 'clothing', 'sale', 'stores'],
      referenceOrder: ['Home', 'shoes', 'clothing', 'sale', 'stores'],
      referencePage: `${SITE}/`,
      pagesAgreeing: 2,
    });
    expect(f?.message).toContain('consistent-navigation');
  });

  it('allows links added or left out, and compares each repeated navigation on its own', () => {
    const footer = (keys: readonly string[]) => nav(keys, '#footer-nav');
    const findings = navigationOrderFindings([
      view('/', { navs: [nav(MENU), footer(['/about', '/jobs', '/press'])] }),
      view('/shoes', {
        navs: [
          nav(['/', '/shoes', '/new', '/clothing', '/stores']),
          footer(['/about', '/jobs', '/press', '/blog']),
        ],
      }),
    ]);
    expect(findings).toEqual([]);
  });
});

describe('3.2.4 consistent identification', () => {
  const basket = (name: string, selector = '#basket') =>
    control({ key: `${SITE}/basket`, name, selector });

  it('reports a link to the same place named differently, on the odd page', () => {
    const findings = identificationFindings([
      view('/', { controls: [basket('Basket (2 items)')] }),
      view('/shoes', { controls: [basket('Your bag (2 items)', '#bag')] }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'at/identification-inconsistent',
      tier: 'likely',
      page: { url: `${SITE}/shoes` },
      target: { selector: '#bag', role: 'link', name: 'Your bag (2 items)' },
    });
    expect(findings[0]?.evidence.data).toMatchObject({
      destination: `${SITE}/basket`,
      name: 'Your bag (2 items)',
      referenceName: 'Basket (2 items)',
    });
  });

  it('accepts names that share their words, and pages with two names for one place', () => {
    expect(
      identificationFindings([
        view('/', { controls: [basket('Basket (2 items)')] }),
        view('/shoes', { controls: [basket('Basket (0 items)')] }),
      ]),
    ).toEqual([]);
    // A logo and a "Home" link both open "/": no single name on either page to compare.
    const home = (name: string) => control({ key: `${SITE}/`, name });
    expect(
      identificationFindings([
        view('/', { controls: [home('Northwind'), home('Home')] }),
        view('/shoes', { controls: [home('Northwind'), home('Start')] }),
      ]),
    ).toEqual([]);
  });

  it('leaves the main content alone', () => {
    const inMain = (name: string) =>
      control({ key: `${SITE}/basket`, name, repeatedPart: false, slot: 'main' });
    expect(
      identificationFindings([
        view('/', { controls: [inMain('Go to your basket')] }),
        view('/shoes', { controls: [inMain('Checkout now')] }),
      ]),
    ).toEqual([]);
  });

  it('asks about the same icon on controls named differently', () => {
    const icon = (name: string) =>
      control({ icon: `${SITE}/search.svg`, name, selector: '#search' });
    const findings = identificationFindings([
      view('/', { controls: [icon('Search')] }),
      view('/offers', { controls: [icon('Find')] }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'at/icon-name-inconsistent',
      tier: 'needs-review',
      page: { url: `${SITE}/offers` },
    });
    expect(findings[0]?.question).toMatch(/search\.svg.*"Find".*"Search".*\?$/);
  });

  it("doesn't ask about an icon when the destination already compares the links", () => {
    const icon = (name: string) =>
      control({ icon: `${SITE}/cart.svg`, key: `${SITE}/basket`, name });
    const findings = identificationFindings([
      view('/', { controls: [icon('Basket')] }),
      view('/offers', { controls: [icon('Bag')] }),
    ]);
    expect(findings.map((f) => f.ruleId)).toEqual(['at/identification-inconsistent']);
  });
});

describe('3.2.4 repeated controls with no name', () => {
  const navImage = (file: string) =>
    control({
      icon: `${SITE}/img/${file}`,
      name: '',
      selector: `#${file.replace('.gif', '')} > a`,
    });

  it('asks once per page about controls repeated with no name anywhere', () => {
    const menu = () => [navImage('nav_home.gif'), navImage('nav_news.gif')];
    const findings = unnamedFindings([
      view('/home.html', { controls: menu() }),
      view('/news.html', { controls: menu() }),
    ]);
    expect(findings.map((f) => f.page.url)).toEqual([`${SITE}/home.html`, `${SITE}/news.html`]);
    expect(findings[0]).toMatchObject({
      ruleId: 'at/repeated-control-unnamed',
      wcag: ['3.2.4'],
      tier: 'needs-review',
      target: { selector: '#nav_home > a' },
    });
    expect(findings[0]?.message).toContain('"nav_home.gif", "nav_news.gif"');
    expect(findings[0]?.question).toMatch(/\?$/);
    expect(findings[0]?.evidence.data?.['components']).toHaveLength(2);
  });

  it('leaves alone a control named on some page, on one page only, or not shown', () => {
    expect(
      unnamedFindings([
        view('/a', { controls: [navImage('x.gif')] }),
        view('/b', { controls: [{ ...navImage('x.gif'), name: 'News' }] }),
      ]),
    ).toEqual([]);
    expect(unnamedFindings([view('/a', { controls: [navImage('x.gif')] }), view('/b')])).toEqual(
      [],
    );
    const hidden = { ...navImage('x.gif'), rendered: false };
    expect(
      unnamedFindings([view('/a', { controls: [hidden] }), view('/b', { controls: [hidden] })]),
    ).toEqual([]);
  });
});

describe('3.2.6 consistent help', () => {
  const help = (key: string, name: string, slot: ConsistencyControl['slot'], selector = '#help') =>
    control({ key, name, slot, selector });

  it('recognises help by name, address, phone and email', () => {
    expect(isHelp({ name: 'Help and contact' })).toBe(true);
    expect(isHelp({ name: 'FAQs' })).toBe(true);
    expect(isHelp({ name: 'Chat with us' })).toBe(true);
    expect(isHelp({ name: 'Customer service' })).toBe(true);
    expect(isHelp({ key: `${SITE}/contact-us`, name: 'Talk to us' })).toBe(true);
    expect(isHelp({ key: 'tel:+15550100', name: '555 0100' })).toBe(true);
    expect(isHelp({ key: 'mailto:a@shop.test', name: 'Email' })).toBe(true);
    expect(isHelp({ key: `${SITE}/shoes`, name: 'Shoes' })).toBe(false);
    expect(isHelp({ name: 'Supported browsers' })).toBe(false);
  });

  it("recognises help in the page's language, and English on every page", () => {
    expect(isHelp({ name: 'Kontakt' }, 'de')).toBe(true);
    expect(isHelp({ name: 'Foire aux questions' }, 'fr-FR')).toBe(true);
    expect(isHelp({ key: `${SITE}/hilfe`, name: 'Service' }, 'de')).toBe(true);
    expect(isHelp({ key: `${SITE}/ayuda.html`, name: 'Centro' }, 'es')).toBe(true);
    expect(isHelp({ name: 'Help' }, 'de')).toBe(true);
    expect(isHelp({ name: 'Kontakt' }, 'en')).toBe(false);
    // No language declared: every language's words count.
    expect(isHelp({ name: 'Kontakt' })).toBe(true);
  });

  it('recognises a link or button named with a phone number', () => {
    expect(isHelp({ key: `${SITE}/kontakt`, name: '+49 30 1234567' }, 'en')).toBe(true);
    expect(isHelp({ name: '0800 123 4567' })).toBe(true);
    expect(isHelp({ name: 'Order 123 456 789' })).toBe(false);
  });

  it('handles a long adversarial name and address quickly', () => {
    const started = Date.now();
    isHelp({ name: `${'help'.repeat(50_000)}x`, key: `${SITE}/${'help/'.repeat(20_000)}x` });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('reports help that moves from before the main content to after it', () => {
    const findings = helpOrderFindings([
      view('/', { controls: [help('#help', 'Help and contact', 'before-main')] }),
      view('/products', {
        controls: [help('#help', 'Help and contact', 'after-main', '#help-link')],
      }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'at/help-order-inconsistent',
      wcag: ['3.2.6'],
      tier: 'likely',
      page: { url: `${SITE}/products` },
      target: { selector: '#help-link' },
    });
    expect(findings[0]?.evidence.data).toMatchObject({
      difference: 'region',
      where: ['after-main'],
      referenceWhere: ['before-main'],
    });
  });

  it('reports help mechanisms in a different order in the same part of the page', () => {
    const footer = (keys: readonly [string, string][]) =>
      keys.map(([k, n]) => help(k, n, 'after-main', `#${n.toLowerCase()}`));
    const findings = helpOrderFindings([
      view('/', {
        controls: footer([
          [`${SITE}/contact`, 'Contact'],
          [`${SITE}/faq`, 'FAQ'],
        ]),
      }),
      view('/a', {
        controls: footer([
          [`${SITE}/contact`, 'Contact'],
          [`${SITE}/faq`, 'FAQ'],
        ]),
      }),
      view('/b', {
        controls: footer([
          [`${SITE}/faq`, 'FAQ'],
          [`${SITE}/contact`, 'Contact'],
        ]),
      }),
    ]);
    expect(findings.map((f) => [f.page.url, f.evidence.data?.['difference']])).toEqual([
      [`${SITE}/b`, 'order'],
    ]);
  });

  it('accepts help added or left out, and help in both header and footer on one page', () => {
    const a = helpItems(
      view('/', {
        controls: [
          help(`${SITE}/contact`, 'Contact', 'before-main'),
          help(`${SITE}/contact`, 'Contact', 'after-main'),
          help(`${SITE}/faq`, 'FAQ', 'after-main'),
        ],
      }),
    );
    const b = helpItems(
      view('/a', {
        controls: [
          help(`${SITE}/contact`, 'Contact', 'after-main'),
          help('tel:+1555', 'Call', 'after-main'),
        ],
      }),
    );
    expect(compareHelp(a, b)).toBeNull();
    expect(compareHelp(a, helpItems(view('/c')))).toBeUndefined();
  });

  it('counts phone numbers shown as text, in page order, as the same help as a tel: link', () => {
    const phone = (before: number, slot: PhoneMention['slot'] = 'after-main'): PhoneMention => ({
      key: 'tel:+49301234567',
      name: '+49 30 1234567',
      selector: '#hotline',
      slot,
      before,
    });
    const items = helpItems(
      view('/', {
        controls: [
          help(`${SITE}/shoes`, 'Shoes', 'before-main'),
          help(`${SITE}/kontakt`, 'Kontakt', 'after-main'),
          help(`${SITE}/faq`, 'FAQ', 'after-main'),
        ],
        lang: 'de',
        phones: [phone(2)],
      }),
    );
    expect([...items.values()].map((i) => [i.id, i.index])).toEqual([
      [`${SITE}/kontakt`, 0],
      ['tel:+49301234567', 1],
      [`${SITE}/faq`, 2],
    ]);
    const linked = helpItems(
      view('/a', { controls: [help('tel:+49301234567', 'Anrufen', 'before-main')] }),
    );
    expect(compareHelp(helpItems(view('/b', { phones: [phone(0)] })), linked)).toEqual({
      id: 'tel:+49301234567',
      kind: 'region',
    });
    // A number after the last control comes last.
    expect([...helpItems(view('/c', { phones: [phone(5, 'before-main')] })).keys()]).toEqual([
      'tel:+49301234567',
    ]);
  });

  it('reports German help that moves from the header to the footer', () => {
    const page = (path: string, slot: ConsistencyControl['slot']) =>
      view(path, {
        lang: 'de',
        controls: [help(`${SITE}/kontakt`, 'Hilfe und Kontakt', slot, '#hilfe')],
      });
    const findings = helpOrderFindings([
      page('/', 'before-main'),
      page('/produkte', 'before-main'),
      page('/versand', 'after-main'),
    ]);
    expect(findings.map((f) => [f.page.url, f.target.selector])).toEqual([
      [`${SITE}/versand`, '#hilfe'],
    ]);
    expect(findings[0]?.evidence.data).toMatchObject({
      help: 'Hilfe und Kontakt',
      difference: 'region',
      pagesAgreeing: 2,
    });
  });

  it('reports a phone number shown as text that moves from the header to the footer', () => {
    const page = (path: string, slot: PhoneMention['slot']) =>
      view(path, {
        lang: 'fr',
        phones: [
          { key: 'tel:+33123456789', name: '+33 1 23 45 67 89', selector: '#tel', slot, before: 0 },
        ],
      });
    const findings = helpOrderFindings([page('/', 'before-main'), page('/a', 'after-main')]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      page: { url: `${SITE}/a` },
      target: { selector: '#tel', name: '+33 1 23 45 67 89' },
    });
  });

  it('ignores help links in the main content', () => {
    expect(
      helpItems(
        view('/', { controls: [{ ...help('#help', 'Help', 'main'), repeatedPart: false }] }),
      ).size,
    ).toBe(0);
  });
});

describe('siteConsistencyPass', () => {
  const other: Finding = createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: `${SITE}/` },
    target: { selector: 'img' },
    message: 'Image has no alt.',
  });

  it('passes findings through and adds nothing for a single page', () => {
    const views = [view('/', { navs: [nav(MENU)] })];
    expect(siteConsistencyPass([other], views)).toEqual([other]);
  });

  it('adds the findings of every check after the others', () => {
    const out = siteConsistencyPass(
      [other],
      [
        view('/', {
          navs: [nav(MENU)],
          controls: [control({ key: `${SITE}/basket`, name: 'Basket' })],
        }),
        view('/shoes', {
          navs: [nav([...MENU].reverse())],
          controls: [control({ key: `${SITE}/basket`, name: 'Bag' })],
        }),
      ],
    );
    expect(out.map((f) => f.ruleId)).toEqual([
      'static/image-alt',
      'at/navigation-order-inconsistent',
      'at/identification-inconsistent',
    ]);
  });

  it(`keeps at most ${MAX_FINDINGS_PER_PAGE} findings of one rule on one page`, () => {
    const many = (name: string) =>
      Array.from({ length: MAX_FINDINGS_PER_PAGE + 5 }, (_, i) =>
        control({ key: `${SITE}/p${i}`, name: `${name} ${String.fromCharCode(97 + i)}` }),
      );
    const out = siteConsistencyPass(
      [],
      [view('/', { controls: many('Alpha') }), view('/b', { controls: many('Beta') })],
    );
    expect(out).toHaveLength(MAX_FINDINGS_PER_PAGE);
  });
});
