import { createFinding, type Finding } from '@clear-a11y/core';
import {
  collapseTitleQuestions,
  duplicateTitleFinding,
  duplicateTitleGroups,
  isStaleRouteTitle,
  normalizeTitle,
  pageKey,
  pageTitleDuplicateRule,
  pageTitleRouteUnchangedRule,
  pageTitleSiteRules,
  routeChange,
  siteTitlePass,
  type PageTitleView,
} from './page-titles.js';

const view = (
  url: string,
  title: string,
  heading?: string,
  contentKey?: string,
): PageTitleView => ({
  url: `https://shop.test${url}`,
  viewport: 'desktop',
  title,
  ...(heading ? { heading } : {}),
  ...(contentKey ? { contentKey } : {}),
});

const siteNameOnly = (url: string, title: string, viewport = 'desktop'): Finding =>
  createFinding({
    ruleId: 'at/page-title-site-name-only',
    wcag: ['2.4.2'],
    tier: 'needs-review',
    confidence: 0.6,
    engine: 'engine-at',
    page: { url: `https://shop.test${url}`, state: 'default', viewport },
    target: { selector: 'title' },
    message: `The page title "${title}" is only the site name.`,
    question: `Does the title "${title}" say what this page is?`,
    evidence: { html: `<title>${title}</title>`, data: { basis: 'site-name', title } },
  });

const other = (url: string): Finding =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: `https://shop.test${url}` },
    target: { selector: 'img' },
    message: 'Image has no alt.',
  });

describe('pageKey', () => {
  it('drops the query string, the fragment, a trailing slash and an index file name', () => {
    expect(pageKey('https://a.test/help?page=2')).toBe('https://a.test/help');
    expect(pageKey('https://a.test/help#top')).toBe('https://a.test/help');
    expect(pageKey('https://a.test/help/')).toBe('https://a.test/help');
    expect(pageKey('https://a.test/help/index.html')).toBe('https://a.test/help');
    expect(pageKey('https://a.test/')).toBe('https://a.test/');
    expect(pageKey('https://a.test/index.html')).toBe('https://a.test/');
    expect(pageKey('https://A.test/Help')).toBe('https://a.test/Help');
  });

  it('keeps different paths apart and returns anything that is not an address as it is', () => {
    expect(pageKey('https://a.test/help/delivery')).not.toBe(pageKey('https://a.test/help'));
    expect(pageKey('not a url')).toBe('not a url');
  });

  it('handles a long adversarial path quickly', () => {
    const long = `https://a.test/${'index.html/'.repeat(5000)}x${'/'.repeat(5000)}`;
    const start = Date.now();
    pageKey(long);
    normalizeTitle(`${' \t'.repeat(50_000)}x`);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe('normalizeTitle', () => {
  it('ignores case, extra spaces and width variants', () => {
    expect(normalizeTitle('  Help  –\n Northwind ')).toBe('help – northwind');
    expect(normalizeTitle('ＨＥＬＰ')).toBe('help');
  });
});

describe('duplicateTitleGroups', () => {
  it('groups different pages with one title and different headings', () => {
    const groups = duplicateTitleGroups([
      view('/help', 'Help centre – Northwind', 'Help centre'),
      view('/help/delivery', 'Help – Northwind', 'Delivery'),
      view('/help/returns', 'help –  Northwind', 'Returns'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.title).toBe('Help – Northwind');
    expect(groups[0]?.pages.map((p) => p.heading)).toEqual(['Delivery', 'Returns']);
  });

  it('does not count addresses that differ only by query string or fragment', () => {
    expect(
      duplicateTitleGroups([
        view('/list?page=1', 'Products', 'Products', 'a'),
        view('/list?page=2', 'Products', 'Products', 'b'),
        view('/list#filters', 'Products', 'Products', 'c'),
      ]),
    ).toEqual([]);
  });

  it('does not count the same content at two addresses', () => {
    expect(
      duplicateTitleGroups([
        view('/about', 'About us', 'About us', 'k1'),
        view('/company/about', 'About us', 'About us', 'k1'),
      ]),
    ).toEqual([]);
  });

  it('tells pages with one heading apart by their content', () => {
    const groups = duplicateTitleGroups([
      view('/blog', 'Blog', 'Blog', 'k1'),
      view('/blog/page/2', 'Blog', 'Blog', 'k2'),
    ]);
    expect(groups).toHaveLength(1);
  });

  it('leaves empty titles to static/document-title and keeps the first view of a page', () => {
    expect(duplicateTitleGroups([view('/a', '  ', 'A'), view('/b', '', 'B')])).toEqual([]);
    const groups = duplicateTitleGroups([
      view('/a', 'Shop', 'A'),
      { ...view('/a', 'Shop', 'A'), viewport: 'mobile' },
      view('/b', 'Shop', 'B'),
    ]);
    expect(groups[0]?.pages.map((p) => p.viewport)).toEqual(['desktop', 'desktop']);
  });
});

describe('duplicateTitleFinding', () => {
  it('asks one question on the first page and lists every page', () => {
    const [group] = duplicateTitleGroups([
      view('/help/delivery', 'Help – Northwind', 'Delivery'),
      view('/help/returns', 'Help – Northwind', 'Returns'),
    ]);
    const f = duplicateTitleFinding(group!);
    expect(f.ruleId).toBe('at/page-title-duplicate');
    expect(f.tier).toBe('needs-review');
    // Produced by the runner's site pass, not by engine-at.
    expect(f.engine).toBe('runner');
    expect(f.wcag).toEqual(['2.4.2']);
    expect(f.page.url).toBe('https://shop.test/help/delivery');
    expect(f.target.selector).toBe('title');
    expect(f.question).toContain('2 pages are all titled "Help – Northwind"');
    expect(f.question).toContain('/help/delivery, /help/returns');
    expect(f.fix).toContain('"Delivery"');
    expect(f.evidence.data?.['pages']).toEqual([
      { url: 'https://shop.test/help/delivery', heading: 'Delivery' },
      { url: 'https://shop.test/help/returns', heading: 'Returns' },
    ]);
  });

  it('names five pages and counts the rest', () => {
    const views = Array.from({ length: 8 }, (_, i) => view(`/p${i}`, 'Shop', `Page ${i}`));
    const f = duplicateTitleFinding(duplicateTitleGroups(views)[0]!);
    expect(f.question).toContain('/p4 and 3 more');
    expect(f.evidence.data?.['pageCount']).toBe(8);
  });
});

describe('collapseTitleQuestions', () => {
  it('turns one question per page into one question for the pages that share the title', () => {
    const findings = [
      siteNameOnly('/returns', 'Northwind'),
      other('/returns'),
      siteNameOnly('/delivery', 'Northwind'),
    ];
    const out = collapseTitleQuestions(findings, [
      'https://shop.test/delivery',
      'https://shop.test/returns',
    ]);
    // The question takes the place of its first page's finding.
    expect(out.map((f) => f.ruleId)).toEqual(['static/image-alt', 'at/page-title-site-name-only']);
    const q = out[1];
    expect(q?.page.url).toBe('https://shop.test/delivery');
    expect(q?.question).toBe(
      '2 pages are titled "Northwind": /delivery, /returns. Does that title say what each of them is, so someone could tell them apart?',
    );
    expect(q?.evidence.data?.['pages']).toEqual([
      'https://shop.test/delivery',
      'https://shop.test/returns',
    ]);
    expect(q?.evidence.data?.['basis']).toBe('site-name');
  });

  it('leaves a question on one page, different titles and other viewports apart', () => {
    const one = [siteNameOnly('/a', 'Northwind')];
    expect(collapseTitleQuestions(one)).toEqual(one);
    const titles = [siteNameOnly('/a', 'Northwind'), siteNameOnly('/b', 'Southwind')];
    expect(collapseTitleQuestions(titles)).toEqual(titles);
    const viewports = [siteNameOnly('/a', 'Northwind'), siteNameOnly('/b', 'Northwind', 'mobile')];
    expect(collapseTitleQuestions(viewports)).toEqual(viewports);
  });

  it('collapses route findings with the same stale title', () => {
    const route = (url: string) =>
      createFinding({
        ruleId: pageTitleRouteUnchangedRule.id,
        wcag: ['2.4.2'],
        tier: 'likely',
        confidence: 0.8,
        engine: 'runner',
        page: { url: `https://shop.test${url}` },
        target: { selector: 'title' },
        message: 'The title stayed the same.',
        evidence: { data: { title: 'Shop' } },
      });
    const out = collapseTitleQuestions([route('/a'), route('/b'), route('/c')]);
    expect(out).toHaveLength(1);
    expect(out[0]?.question).toBeUndefined();
    expect(out[0]?.message).toContain('3 pages titled "Shop"');
  });
});

describe('siteTitlePass', () => {
  it('adds one duplicate-title question per shared title', () => {
    const out = siteTitlePass(
      [other('/a')],
      [view('/a', 'Shop', 'Shoes'), view('/b', 'Shop', 'Coats'), view('/c', 'Coats – Shop', 'C')],
    );
    expect(out.map((f) => f.ruleId)).toEqual(['static/image-alt', 'at/page-title-duplicate']);
  });

  it('asks once when the shared title is the site name the site-name question is about', () => {
    const out = siteTitlePass(
      [siteNameOnly('/delivery', 'Northwind'), siteNameOnly('/returns', 'Northwind')],
      [
        view('/delivery', 'Northwind', 'Delivery'),
        view('/', 'Northwind', 'Help centre'),
        view('/returns', 'Northwind', 'Returns'),
      ],
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.ruleId).toBe('at/page-title-site-name-only');
    expect(out[0]?.page.url).toBe('https://shop.test/delivery');
  });

  it('asks no duplicate-title question when a stale route title already explains it', () => {
    const route = (url: string) =>
      createFinding({
        ruleId: pageTitleRouteUnchangedRule.id,
        wcag: ['2.4.2'],
        tier: 'likely',
        confidence: 0.8,
        engine: 'runner',
        page: { url: `https://shop.test${url}` },
        target: { selector: 'title' },
        message: 'The title stayed the same.',
        evidence: { data: { title: 'Northwind Shop' } },
      });
    const out = siteTitlePass(
      [route('/orders'), route('/account')],
      [view('/account', 'Northwind Shop', 'Account'), view('/orders', 'Northwind Shop', 'Orders')],
    );
    expect(out.map((f) => [f.ruleId, f.page.url])).toEqual([
      ['at/page-title-route-unchanged', 'https://shop.test/account'],
    ]);
  });

  it('adds nothing for a scan of one page', () => {
    expect(siteTitlePass([], [view('/a', 'Shop', 'A')])).toEqual([]);
  });
});

describe('routeChange', () => {
  it('sees a new path or a new hash route', () => {
    expect(routeChange('https://a.test/orders', 'https://a.test/settings')).toBe('path');
    expect(routeChange('https://a.test/#/orders', 'https://a.test/#/settings')).toBe('hash');
    expect(routeChange('https://a.test/', 'https://a.test/#!/settings')).toBe('hash');
  });

  it('ignores a query string, a plain fragment, the same page and another origin', () => {
    expect(routeChange('https://a.test/list', 'https://a.test/list?page=2')).toBeUndefined();
    expect(routeChange('https://a.test/list', 'https://a.test/list#top')).toBeUndefined();
    expect(routeChange('https://a.test/help/', 'https://a.test/help/index.html')).toBeUndefined();
    expect(routeChange('https://a.test/a', 'https://b.test/b')).toBeUndefined();
    expect(routeChange('nope', 'https://a.test/b')).toBeUndefined();
  });
});

describe('isStaleRouteTitle', () => {
  const before = { url: 'https://a.test/orders', title: 'Orders – Shop', heading: 'Orders' };

  it('is true when the route and heading changed and the title did not', () => {
    expect(
      isStaleRouteTitle(before, {
        url: 'https://a.test/settings',
        title: 'Orders – Shop',
        heading: 'Settings',
      }),
    ).toBe(true);
  });

  it('is false when the title followed, the heading stayed or the route did not change', () => {
    const after = { url: 'https://a.test/settings', title: 'Settings – Shop', heading: 'Settings' };
    expect(isStaleRouteTitle(before, after)).toBe(false);
    expect(isStaleRouteTitle(before, { ...after, title: before.title, heading: 'Orders' })).toBe(
      false,
    );
    expect(
      isStaleRouteTitle(before, {
        ...after,
        title: before.title,
        url: 'https://a.test/orders?x=1',
      }),
    ).toBe(false);
    expect(
      isStaleRouteTitle(
        { url: before.url, title: before.title },
        { ...after, title: before.title },
      ),
    ).toBe(false);
  });
});

describe('pageTitleSiteRules', () => {
  it('are 2.4.2 rules of the runner under at/ ids: a question for shared titles, likely for stale routes', () => {
    expect(pageTitleSiteRules.map((r) => [r.id, r.tier, r.engine])).toEqual([
      ['at/page-title-duplicate', 'needs-review', 'runner'],
      ['at/page-title-route-unchanged', 'likely', 'runner'],
    ]);
    expect(pageTitleDuplicateRule.wcag).toEqual(['2.4.2']);
  });
});
