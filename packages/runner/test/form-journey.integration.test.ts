import { expectFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const REDUNDANT = 'states/redundant-entry';
const NO_SAFEGUARD = 'states/error-prevention-missing';

const scanSet = async (dir: string, ...pages: string[]) => {
  const base = await harness.baseUrl();
  return scan({
    targets: pages.map((p) => new URL(`${dir}/${p}`, base).href),
    only: ['states'],
    states: false,
    config: {
      output: { screenshots: false },
      viewports: [{ name: 'desktop', width: 1280, height: 800 }],
    },
  });
};

describe('forms followed from page to page (integration, 3.3.7, 3.3.4, #119)', () => {
  it('asks on the billing step that asks for the delivery address again', async () => {
    const result = await scanSet('wcag/3-3-7-redundant-entry', 'billing.html', 'shipping.html');
    const finding = expectFinding(result.findings, { ruleId: REDUNDANT, selector: '#bill-line1' });
    expect(finding.tier).toBe('needs-review');
    expect(finding.engine).toBe('runner');
    expect(finding.wcag).toEqual(['3.3.7']);
    expect(finding.page.url).toMatch(/3-3-7-redundant-entry\/billing\.html$/);
    expect(finding.question).toMatch(/\?$/);
    expect(result.findings.filter((f) => f.ruleId === REDUNDANT)).toHaveLength(1);
  }, 120_000);

  it('asks on the checkout whose one press pays with no review and no undo', async () => {
    const result = await scanSet('wcag/3-3-4-error-prevention', 'checkout.html', 'placed.html');
    const finding = expectFinding(result.findings, { ruleId: NO_SAFEGUARD, selector: '#pay-now' });
    expect(finding.tier).toBe('needs-review');
    expect(finding.wcag).toEqual(['3.3.4']);
    expect(finding.page.url).toMatch(/3-3-4-error-prevention\/checkout\.html$/);
    expect(finding.question).toMatch(/\?$/);
    expect(result.findings.filter((f) => f.ruleId === NO_SAFEGUARD)).toHaveLength(1);
  }, 120_000);

  it('asks on the account page whose one press deletes the account with no confirmation or undo', async () => {
    const result = await scanSet('wcag/3-3-4-data-deletion', 'account.html', 'deleted.html');
    const finding = expectFinding(result.findings, {
      ruleId: NO_SAFEGUARD,
      selector: '#delete-now',
    });
    expect(finding.tier).toBe('needs-review');
    expect(finding.wcag).toEqual(['3.3.4']);
    expect(finding.page.url).toMatch(/3-3-4-data-deletion\/account\.html$/);
    expect(finding.evidence.data?.['kind']).toBe('deletion');
    expect(finding.evidence.data?.['nextPage']).toMatch(/3-3-4-data-deletion\/deleted\.html$/);
    expect(finding.question).toMatch(/\?$/);
    expect(result.findings.filter((f) => f.ruleId === NO_SAFEGUARD)).toHaveLength(1);
  }, 120_000);

  it('finds nothing with a "same as" choice, a review step and a cancel link, or search forms', async () => {
    for (const [dir, pages] of [
      ['wcag/3-3-7-redundant-entry-ok', ['billing.html', 'shipping.html']],
      ['wcag/3-3-4-error-prevention-ok', ['checkout.html', 'placed.html', 'review.html']],
      [
        'wcag/3-3-4-data-deletion-ok',
        ['account.html', 'card-removed.html', 'cards.html', 'confirm.html', 'deleted.html'],
      ],
      ['at/icon-name-inconsistent', ['index.html', 'offers.html']],
    ] as const) {
      const result = await scanSet(dir, ...pages);
      expect(
        result.findings.filter((f) => f.ruleId === REDUNDANT || f.ruleId === NO_SAFEGUARD),
        dir,
      ).toEqual([]);
    }
  }, 240_000);

  it('finds nothing on one page of a journey', async () => {
    const result = await scanSet('wcag/3-3-4-error-prevention', 'checkout.html');
    expect(result.findings.filter((f) => f.ruleId === NO_SAFEGUARD)).toEqual([]);
  });

  it('follows a recorded flow in its own order and asks on the step that pays', async () => {
    const base = await harness.baseUrl();
    const result = await scan({
      targets: [new URL('wcag/3-3-4-error-prevention/checkout.html', base).href],
      only: ['states'],
      states: false,
      flows: [
        {
          format: 'clear-a11y-flow',
          version: 1,
          id: 'pay',
          name: 'Pay for the tent',
          start: new URL('wcag/3-3-4-error-prevention/checkout.html', base).href,
          steps: [
            { do: 'scan', state: 'checkout' },
            { do: 'click', target: { role: 'button', name: 'Pay £184.00 now' } },
            { do: 'waitFor', url: 'placed' },
            { do: 'scan', state: 'placed' },
          ],
        },
      ],
      config: {
        output: { screenshots: false },
        viewports: [{ name: 'desktop', width: 1280, height: 800 }],
      },
    });
    expect(result.flows?.[0]?.status).toBe('completed');
    const finding = expectFinding(result.findings, { ruleId: NO_SAFEGUARD, selector: '#pay-now' });
    expect(finding.page.state).toBe('pay/checkout');
    expect(finding.evidence.data?.['nextState']).toBe('pay/placed');
    // The page scanned on its own (no next page in the scan) adds nothing.
    expect(
      result.findings.filter((f) => f.ruleId === NO_SAFEGUARD && f.page.state === 'default'),
    ).toEqual([]);
  }, 180_000);
});
