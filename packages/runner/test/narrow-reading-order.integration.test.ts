import { expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const RULE = 'at/reading-order';

const scanPage = async (page: string, config: Record<string, unknown> = {}) =>
  scan({
    targets: [new URL(page, await harness.baseUrl()).href],
    only: ['at'],
    config: { output: { screenshots: false }, ...config },
  });

describe('reading order at 320 CSS px (integration, #199 lead 2)', () => {
  it('reports a container reordered only by a max-width media query, at the narrow layout', async () => {
    const result = await scanPage('at/reading-order-narrow.html');
    const found = result.findings.filter((f) => f.ruleId === RULE);
    expect(found.map((f) => [f.target.selector, f.page.viewport, f.tier])).toEqual([
      ['#switch-guide', '320px', 'needs-review'],
    ]);
    const [f] = found;
    expect(f?.engine).toBe('engine-at');
    expect(f?.wcag).toEqual(['1.3.2']);
    expect(f?.message.startsWith('At 320 CSS px wide')).toBe(true);
    expect(f?.question?.endsWith('?')).toBe(true);
    expect(f?.evidence.data).toMatchObject({
      layout: { width: 320, height: 256, scanViewport: 'desktop' },
    });
    // Each box is named by its heading or its text, whichever the screen reader says first.
    const data = f?.evidence.data as { spokenOrder: string[]; visualOrder: string[] };
    const at = (list: string[], words: RegExp) => list.findIndex((s) => words.test(s));
    const steps = /What to do|Unscrew/;
    const warning = /Before you start|Switch off/;
    expect(at(data.spokenOrder, steps)).toBeLessThan(at(data.spokenOrder, warning));
    expect(at(data.visualOrder, warning)).toBeLessThan(at(data.visualOrder, steps));
    expect(at(data.visualOrder, warning)).toBeGreaterThanOrEqual(0);
  });

  it('accepts a narrow layout whose order matches the DOM', async () => {
    const result = await scanPage('at/reading-order-narrow-ok.html');
    expect(result.findings).toEqual([]);
  });

  it('reports a reorder at every width once, at the scan viewport', async () => {
    const result = await scanPage('at/reading-order.html');
    const found = result.findings.filter((f) => f.ruleId === RULE);
    expect(found.map((f) => f.page.viewport)).toEqual(['desktop']);
  });

  it('is turned off by at.narrowReadingOrder: false', async () => {
    const result = await scanPage('at/reading-order-narrow.html', {
      at: { narrowReadingOrder: false },
    });
    expectNoFinding(result.findings, { ruleId: RULE });
  });

  it('is not needed when the scan already has a 320 px viewport', async () => {
    const result = await scanPage('at/reading-order-narrow.html', {
      viewports: [{ name: 'phone', width: 320, height: 640 }],
    });
    const found = result.findings.filter((f) => f.ruleId === RULE);
    expect(found.map((f) => [f.target.selector, f.page.viewport])).toEqual([
      ['#switch-guide', 'phone'],
    ]);
  });
});
