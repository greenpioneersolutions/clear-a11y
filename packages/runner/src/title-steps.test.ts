import type { TitleStep } from '@clear-a11y/crawler';
import { siteTitlePass } from './page-titles.js';
import { staleTitleFindings, titleChecksSelected, titleViewsOfSteps } from './title-steps.js';

const step = (path: string, o: Partial<TitleStep> = {}): TitleStep => ({
  url: `https://shop.test${path}`,
  title: 'Orders – Shop',
  heading: 'Orders',
  load: 'document',
  state: 'default',
  viewport: 'desktop',
  ...o,
});

describe('staleTitleFindings', () => {
  it('reports a client-side route change that kept the title, on the page it left', () => {
    const findings = staleTitleFindings([
      step('/orders'),
      step('/settings', { load: 'same-document', heading: 'Settings' }),
    ]);
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f).toMatchObject({
      ruleId: 'at/page-title-route-unchanged',
      tier: 'likely',
      engine: 'runner',
      page: { url: 'https://shop.test/orders', state: 'default', viewport: 'desktop' },
    });
    expect(f?.message).toMatch(/^Going to \/settings changed the address/);
    expect(f?.evidence.data).toMatchObject({
      title: 'Orders – Shop',
      from: 'https://shop.test/orders',
      to: 'https://shop.test/settings',
    });
    expect(f?.evidence.data).not.toHaveProperty('link');
  });

  it('keeps the state of the step the route change started from', () => {
    const [f] = staleTitleFindings([
      step('/orders', { state: 'filters-open' }),
      step('/settings', { load: 'same-document', heading: 'Settings' }),
    ]);
    expect(f?.page.state).toBe('filters-open');
  });

  it('ignores document loads, updated titles, unchanged headings and other viewports', () => {
    const orders = step('/orders');
    expect(staleTitleFindings([orders, step('/settings', { heading: 'Settings' })])).toEqual([]);
    expect(
      staleTitleFindings([
        orders,
        step('/settings', { load: 'same-document', heading: 'Settings', title: 'Settings – Shop' }),
      ]),
    ).toEqual([]);
    expect(staleTitleFindings([orders, step('/orders?page=2', { load: 'same-document' })])).toEqual(
      [],
    );
    expect(
      staleTitleFindings([
        orders,
        step('/settings', { load: 'same-document', heading: 'Settings', viewport: 'mobile' }),
      ]),
    ).toEqual([]);
  });

  it('compares each step with the one just before it', () => {
    const findings = staleTitleFindings([
      step('/orders'),
      step('/settings', { load: 'same-document', heading: 'Settings' }),
      step('/addresses', { load: 'same-document', heading: 'Saved addresses' }),
    ]);
    expect(findings.map((f) => f.page.url)).toEqual([
      'https://shop.test/orders',
      'https://shop.test/settings',
    ]);
  });

  it('reports a stale hash route', () => {
    const findings = staleTitleFindings([
      step('/app#/orders'),
      step('/app#/settings', { load: 'same-document', heading: 'Settings' }),
    ]);
    expect(findings).toHaveLength(1);
  });
});

describe('titleViewsOfSteps', () => {
  it('feeds the site pass, which reports one title on different pages', () => {
    const views = titleViewsOfSteps([
      step('/delivery', { title: 'Help – Shop', heading: 'Delivery', contentKey: 'a' }),
      step('/delivery', { title: 'Help – Shop', heading: 'Delivery', state: 'menu-open' }),
      step('/returns', { title: 'Help – Shop', heading: 'Returns', contentKey: 'b' }),
    ]);
    expect(views[0]).toEqual({
      url: 'https://shop.test/delivery',
      viewport: 'desktop',
      title: 'Help – Shop',
      heading: 'Delivery',
      contentKey: 'a',
    });
    const findings = siteTitlePass([], views);
    expect(findings.map((f) => [f.ruleId, f.page.url, f.evidence.data?.['pageCount']])).toEqual([
      ['at/page-title-duplicate', 'https://shop.test/delivery', 2],
    ]);
  });
});

describe('titleChecksSelected', () => {
  it('follows engine-at: on by default, off when turned off or not chosen', () => {
    expect(titleChecksSelected(undefined)).toBe(true);
    expect(titleChecksSelected({})).toBe(true);
    expect(titleChecksSelected({ at: false })).toBe(false);
    expect(titleChecksSelected({}, ['static'])).toBe(false);
    expect(titleChecksSelected({ at: false }, ['at', 'static'])).toBe(true);
  });
});
