import { expectFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const RULE = 'static/scrollable-region-focusable';

const scanPage = async (page: string, only: string[]) =>
  scan({
    targets: [new URL(page, await harness.baseUrl()).href],
    only,
    config: { output: { screenshots: false } },
  });

describe('axe scrollable-region-focusable settled by the keyboard walk (integration, #193)', () => {
  it('asks a person when the browser itself let Tab reach and scroll the box', async () => {
    const result = await scanPage('static/scroll-region-not-focusable.html', [
      'static',
      'keyboard',
    ]);
    const f = expectFinding(result.findings, { ruleId: RULE, selector: '#terms' });
    expect(f.tier).toBe('needs-review');
    expect(f.question).toContain('Safari');
    expect(f.evidence.data).toMatchObject({
      keyboard: { reachedBy: 'browser', key: 'ArrowDown' },
    });
    // The keyboard pass never resolves the finding on its own.
    expect(result.resolved?.some((r) => r.finding.ruleId === RULE)).toBe(false);
  });

  it('keeps the violation when no keyboard walk measured the box', async () => {
    const result = await scanPage('static/scroll-region-not-focusable.html', ['static']);
    const f = expectFinding(result.findings, { ruleId: RULE, selector: '#terms' });
    expect(f.tier).toBe('violation');
  });
});
