import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const RULE = 'keyboard/hover-link-unreachable';

const scanPage = async (page: string) =>
  scan({
    targets: [new URL(page, await harness.baseUrl()).href],
    only: ['keyboard', 'states'],
    config: { output: { screenshots: false } },
  });

describe('hover links checked from the keyboard (integration, #131)', () => {
  it('reports a submenu that opens only on hover', async () => {
    const result = await scanPage('keyboard/hover-link-unreachable.html');
    const finding = expectFinding(result.findings, { ruleId: RULE, selector: '#nav-services' });
    expect(finding.tier).toBe('likely');
    expect(finding.engine).toBe('engine-keyboard');
    expect(finding.page.state).toBe('default');
    const unreachable = finding.evidence.data?.['unreachable'] as { selector: string }[];
    expect(unreachable.map((l) => l.selector)).toEqual([
      '#sub-web',
      '#sub-hosting',
      '#sub-support',
    ]);
  });

  it('accepts a submenu a disclosure button opens with Enter or Space', async () => {
    const result = await scanPage('keyboard/hover-link-unreachable-ok.html');
    expectNoFinding(result.findings, { ruleId: RULE });
  });

  it('accepts a submenu that also opens while focus is inside the item', async () => {
    const result = await scanPage('keyboard/hover-link-unreachable-focus-within-ok.html');
    expectNoFinding(result.findings, { ruleId: RULE });
  });

  it('needs the states engine: scanning with the keyboard engine alone skips the check', async () => {
    const result = await scan({
      targets: [new URL('keyboard/hover-link-unreachable.html', await harness.baseUrl()).href],
      only: ['keyboard'],
      config: { output: { screenshots: false } },
    });
    expectNoFinding(result.findings, { ruleId: RULE });
  });
});
