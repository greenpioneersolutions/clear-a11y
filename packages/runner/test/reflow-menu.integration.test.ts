import { expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const LOST = 'visual/reflow-content-lost';

const scanPage = async (page: string, only = ['visual', 'states']) =>
  scan({
    targets: [new URL(page, await harness.baseUrl()).href],
    only,
    config: { output: { screenshots: false } },
  });

describe('menus opened at 320 CSS px for lost content (integration, #197)', () => {
  it('raises the question to likely when the menu leaves the quick links out', async () => {
    const result = await scanPage('visual/reflow-menu-replay.html');
    const lost = result.findings.filter((f) => f.ruleId === LOST);
    expect(lost).toHaveLength(1);
    const [f] = lost;
    expect(f?.tier).toBe('likely');
    expect(f?.engine).toBe('engine-visual');
    expect(f?.target.selector).toBe('#site-header');
    expect(f?.question).toBeUndefined();
    expect(f?.evidence.data?.['menuReplay']).toMatchObject({ layout: '320x256' });
    expect(result.resolved?.filter((r) => r.finding.ruleId === LOST)).toEqual([]);
  });

  it('settles the question when the menu holds the quick links', async () => {
    const result = await scanPage('visual/reflow-menu-replay-ok.html');
    expectNoFinding(result.findings, { ruleId: LOST });
    const settled = result.resolved?.filter((r) => r.finding.ruleId === LOST) ?? [];
    expect(settled).toHaveLength(1);
    expect(settled[0]?.finding.tier).toBe('needs-review');
    expect(settled[0]?.resolvedBy).toMatchObject({
      engine: 'runner',
      selector: '#site-header',
      wcag: ['1.4.10'],
      evidence: { data: { mechanism: 'menu-replay', layout: '320x256' } },
    });
  });

  it('keeps the question when state discovery is off', async () => {
    const result = await scanPage('visual/reflow-menu-replay-ok.html', ['visual']);
    const lost = result.findings.filter((f) => f.ruleId === LOST);
    expect(lost.map((f) => f.tier)).toEqual(['needs-review']);
  });

  it('keeps the question about a menu button that opens nothing', async () => {
    const result = await scanPage('visual/reflow-content-lost-menu.html');
    const lost = result.findings.filter((f) => f.ruleId === LOST);
    expect(lost.map((f) => f.tier)).toEqual(['needs-review']);
  });
});
