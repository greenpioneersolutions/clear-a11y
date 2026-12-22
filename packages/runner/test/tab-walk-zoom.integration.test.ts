import { expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const REFLOW = 'keyboard/reflow-tab-stop-lost';
const TEXT = 'keyboard/text-resize-tab-stop-lost';

const scanPage = async (page: string, config: Record<string, unknown> = {}) =>
  scan({
    targets: [new URL(page, await harness.baseUrl()).href],
    only: ['keyboard', 'visual'],
    config: { output: { screenshots: false }, ...config },
  });

describe('the Tab walk at 320 CSS px and at 200% text (integration, #197, #198)', () => {
  it('reports controls taken out of the Tab order at 320 px', async () => {
    const result = await scanPage('keyboard/reflow-tab-stop-lost.html');
    const lost = result.findings.filter((f) => f.ruleId === REFLOW);
    expect(lost.map((f) => f.target.name)).toEqual(['Size 7', 'Size 8', 'Size 9', 'Size 10']);
    for (const f of lost) {
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['1.4.10']);
      expect(f.engine).toBe('runner');
      expect(f.target.selector).toContain('#filters');
      expect(f.evidence.data).toMatchObject({ mode: 'reflow', layout: '320x256', kind: 'missing' });
      expect(f.evidence.focusPath?.length).toBeGreaterThan(0);
    }
    expectNoFinding(result.findings, { ruleId: TEXT });
  });

  it('accepts links that move behind a menu button the keyboard opens', async () => {
    const result = await scanPage('keyboard/reflow-tab-stop-lost-ok.html');
    expectNoFinding(result.findings, { ruleId: REFLOW });
    expectNoFinding(result.findings, { ruleId: TEXT });
  });

  it('accepts a docs layout whose menu button holds the sidebar, header links and theme select', async () => {
    const result = await scanPage('keyboard/reflow-tab-stop-lost-menu-ok.html');
    expectNoFinding(result.findings, { ruleId: REFLOW });
    expectNoFinding(result.findings, { ruleId: TEXT });
  });

  it('reports links a script hides when the text size is doubled', async () => {
    const result = await scanPage('keyboard/text-resize-tab-stop-lost.html');
    const lost = result.findings.filter((f) => f.ruleId === TEXT);
    expect(lost.map((f) => f.target.name)).toContain('Help');
    for (const f of lost) {
      expect(f.tier).toBe('likely');
      expect(f.wcag).toEqual(['1.4.4']);
      expect(f.target.selector).toContain('#site-nav');
      expect(f.evidence.data).toMatchObject({ mode: 'text-size', textSize: '200%' });
    }
    expectNoFinding(result.findings, { ruleId: REFLOW });
  });

  it('accepts links that move behind a More button when the text size is doubled', async () => {
    const result = await scanPage('keyboard/text-resize-tab-stop-lost-ok.html');
    expectNoFinding(result.findings, { ruleId: TEXT });
    expectNoFinding(result.findings, { ruleId: REFLOW });
  });

  it('folds controls engine-visual already reports as gone at 320 px into its finding', async () => {
    const result = await scanPage('visual/reflow-content-lost.html');
    expectNoFinding(result.findings, { ruleId: REFLOW });
    const visual = result.findings.find((f) => f.ruleId === 'visual/reflow-content-lost');
    expect(visual?.evidence.data?.['tabWalk']).toBeDefined();
  });

  it('is turned off by keyboard.zoomWalkMaxStops: 0', async () => {
    const result = await scanPage('keyboard/reflow-tab-stop-lost.html', {
      keyboard: { zoomWalkMaxStops: 0 },
    });
    expectNoFinding(result.findings, { ruleId: REFLOW });
  });

  it('needs the visual engine: scanning with the keyboard engine alone skips the walks', async () => {
    const result = await scan({
      targets: [new URL('keyboard/reflow-tab-stop-lost.html', await harness.baseUrl()).href],
      only: ['keyboard'],
      config: { output: { screenshots: false } },
    });
    expectNoFinding(result.findings, { ruleId: REFLOW });
  });
});
