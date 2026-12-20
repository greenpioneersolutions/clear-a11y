import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const scanPages = async (...pages: string[]) => {
  const base = await harness.baseUrl();
  return scan({
    targets: pages.map((p) => new URL(p, base).href),
    only: ['keyboard'],
    states: false,
    config: {
      output: { screenshots: false },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
    },
  });
};

const repeated = ['index.html', 'services.html', 'contact.html'].map(
  (p) => `keyboard/skip-link-missing-repeated/${p}`,
);
const oneOff = ['index.html', 'shoes.html', 'help.html'].map(
  (p) => `keyboard/skip-link-missing-one-off-ok/${p}`,
);

describe('blocks repeated across pages (integration, #206 item 3)', () => {
  it('reports a header and menu repeated on every page, with no way past it, as likely', async () => {
    const result = await scanPages(...repeated);
    const findings = result.findings.filter((f) => f.ruleId === 'keyboard/skip-link-missing');
    expect(findings).toHaveLength(3);
    for (const f of findings) {
      expect(f.tier).toBe('likely');
      expect(f.engine).toBe('engine-keyboard');
      expect(f.question).toBeUndefined();
      expect(f.evidence.data?.['repeatedOn']).toHaveLength(2);
      expect(f.evidence.data?.['tabPresses']).toMatchObject({ withSkip: null });
    }
  });

  it('asks about the same page scanned alone: one page cannot tell whether the block repeats', async () => {
    const result = await scanPages(repeated[0] as string);
    const f = expectFinding(result.findings, { ruleId: 'keyboard/skip-link-missing' });
    expect(f.tier).toBe('needs-review');
    expect(f.question).toBeTruthy();
  });

  it('settles a landing page whose list of links is on no other page of the site', async () => {
    const result = await scanPages(...oneOff);
    expectNoFinding(result.findings, { ruleId: 'keyboard/skip-link-missing' });
    const settled = (result.resolved ?? []).filter(
      (r) => r.finding.ruleId === 'keyboard/skip-link-missing',
    );
    expect(settled).toHaveLength(1);
    expect(settled[0]?.finding.page.url).toMatch(/skip-link-missing-one-off-ok\/index\.html$/);
    expect(settled[0]?.resolvedBy).toMatchObject({
      engine: 'runner',
      evidence: { data: { mechanism: 'not-repeated', pagesCompared: 2 } },
    });
  });
});
