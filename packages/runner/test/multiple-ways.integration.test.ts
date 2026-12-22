import { expectFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const RULE = 'at/multiple-ways-missing';

const scanSet = async (dir: string, ...pages: string[]) => {
  const base = await harness.baseUrl();
  return scan({
    targets: pages.map((p) => new URL(`${dir}/${p}`, base).href),
    only: ['at'],
    states: false,
    config: {
      output: { screenshots: false },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
    },
  });
};

describe('multiple ways across the pages of a scan (integration, 2.4.5, #119)', () => {
  it('asks once, on the home page, about help pages joined only by "Next" links', async () => {
    const result = await scanSet(
      'wcag/2-4-5-multiple-ways',
      'delivery.html',
      'index.html',
      'returns.html',
    );
    const finding = expectFinding(result.findings, { ruleId: RULE, selector: 'html' });
    expect(finding.tier).toBe('needs-review');
    expect(finding.engine).toBe('runner');
    expect(finding.wcag).toEqual(['2.4.5']);
    expect(finding.page.url).toMatch(/2-4-5-multiple-ways\/index\.html$/);
    expect(finding.question).toMatch(/\?$/);
    expect(finding.evidence.data?.['pages']).toHaveLength(3);
    expect(result.findings.filter((f) => f.ruleId === RULE)).toHaveLength(1);
  }, 120_000);

  it('finds nothing with a navigation menu and a site map, or on a checkout', async () => {
    for (const [dir, pages] of [
      ['wcag/2-4-5-multiple-ways-ok', ['delivery.html', 'index.html', 'sitemap.html']],
      ['wcag/3-3-4-error-prevention-ok', ['checkout.html', 'placed.html', 'review.html']],
      ['at/page-title-duplicate-ok', ['delivery.html', 'index.html', 'returns.html']],
    ] as const) {
      const result = await scanSet(dir, ...pages);
      expect(
        result.findings.filter((f) => f.ruleId === RULE),
        dir,
      ).toEqual([]);
    }
  }, 240_000);

  it('finds nothing in a scan of fewer than three linked pages', async () => {
    const result = await scanSet('wcag/2-4-5-multiple-ways', 'index.html', 'delivery.html');
    expect(result.findings.filter((f) => f.ruleId === RULE)).toEqual([]);
  });
});
