import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const scanPages = async (...pages: string[]) => {
  const base = await harness.baseUrl();
  return scan({
    targets: pages.map((p) => new URL(p, base).href),
    only: ['at'],
    states: false,
    config: {
      output: { screenshots: false },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
    },
  });
};

const set = (dir: string) =>
  ['delivery.html', 'index.html', 'returns.html'].map((p) => `at/${dir}/${p}`);

describe('page titles across pages and routes (integration, #203)', () => {
  it('asks once about two pages that share a title', async () => {
    const result = await scanPages(...set('page-title-duplicate'));
    const finding = expectFinding(result.findings, {
      ruleId: 'at/page-title-duplicate',
      selector: 'title',
    });
    expect(finding.tier).toBe('needs-review');
    expect(finding.engine).toBe('runner');
    expect(finding.page.url).toMatch(/page-title-duplicate\/delivery\.html$/);
    const pages = finding.evidence.data?.['pages'] as { url: string; heading?: string }[];
    expect(pages.map((p) => p.heading)).toEqual(['Delivery', 'Returns']);
    expect(result.findings.filter((f) => f.ruleId === 'at/page-title-duplicate')).toHaveLength(1);
  });

  it('accepts pages that each have their own title', async () => {
    const result = await scanPages(...set('page-title-duplicate-ok'));
    expectNoFinding(result.findings, { ruleId: 'at/page-title-duplicate' });
  });

  it('reports a stale title shared by two routes of one app once, on the first page', async () => {
    const result = await scanPages(
      'at/page-title-route-unchanged-pages/account.html',
      'at/page-title-route-unchanged-pages/orders.html',
    );
    const titles = result.findings.filter((f) => f.ruleId.startsWith('at/page-title-'));
    expect(titles.map((f) => f.ruleId)).toEqual(['at/page-title-route-unchanged']);
    expect(titles[0]?.page.url).toMatch(/page-title-route-unchanged-pages\/account\.html$/);
    expect(titles[0]?.evidence.data?.['pageCount']).toBe(2);
  });

  it('reports a single-page app route that keeps the old title', async () => {
    const result = await scanPages('at/page-title-route-unchanged.html');
    const finding = expectFinding(result.findings, {
      ruleId: 'at/page-title-route-unchanged',
      selector: 'title',
    });
    expect(finding.tier).toBe('likely');
    expect(finding.engine).toBe('runner');
    expect(finding.evidence.data).toMatchObject({
      title: 'Order history – Northwind Shop',
      headingBefore: 'Order history',
    });
  });

  it('accepts a single-page app that sets the title on every route', async () => {
    const result = await scanPages('at/page-title-route-unchanged-ok.html');
    expectNoFinding(result.findings, { ruleId: 'at/page-title-route-unchanged' });
  });

  it('leaves pages without a script alone: no client-side router to follow', async () => {
    const result = await scanPages('at/page-title-duplicate-ok/index.html');
    expectNoFinding(result.findings, { ruleId: 'at/page-title-route-unchanged' });
    expect(result.errors).toEqual([]);
  });
});
