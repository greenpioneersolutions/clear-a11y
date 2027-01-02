import { expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

const RULE = 'keyboard/pointer-only-state';

const scanPage = async (page: string, only = ['keyboard', 'states']) =>
  scan({
    targets: [new URL(page, await harness.baseUrl()).href],
    only,
    config: { output: { screenshots: false } },
  });

/** The parity finding on `selector`, or the finding it was merged into (`alsoReportedBy`). */
const parityOn = (findings: Awaited<ReturnType<typeof scan>>['findings'], selector: string) =>
  findings.find(
    (f) =>
      f.target.selector === selector &&
      (f.ruleId === RULE ||
        ((f.evidence.data?.['alsoReportedBy'] as string[] | undefined) ?? []).includes(RULE)),
  );

describe('keyboard parity across the state graph (integration, #193)', () => {
  it('reports a click-only menu on a div and a hover-only submenu on a span', async () => {
    const result = await scanPage('keyboard/pointer-only-state.html');
    const account = parityOn(result.findings, '#account-toggle');
    // Ships at likely until the benchmark has measured it (#193); never a violation of its own.
    expect(account?.tier).toBe('likely');
    expect(account?.page.state).toBe('default');
    const products = parityOn(result.findings, '#products-label');
    expect(products?.tier).toBe('likely');
    expect(result.findings.filter((f) => f.ruleId === RULE && f.tier === 'violation')).toEqual([]);
    // On the span, nothing else reports the same selector, so the parity finding is its own.
    const data = (
      products?.ruleId === RULE
        ? products.evidence.data
        : products?.evidence.data?.['keyboardParity']
    ) as
      | {
          reason: string;
          proven: boolean;
          pointerPath: { action: string; selector: string }[];
          keyboardPath: { entry: string; tabWalk: string };
          parity: { reached: number; checked: number };
        }
      | undefined;
    expect(data?.reason).toBe('not-focusable');
    expect(data?.proven).toBe(true);
    expect(data?.pointerPath[0]?.action).toBe('click');
    expect(data?.keyboardPath).toMatchObject({ entry: 'none', tabWalk: 'complete' });
    expect(data?.parity.reached).toBe(0);
    expect(data?.parity.checked).toBeGreaterThanOrEqual(2);
  });

  it('accepts a button-triggered menu and a keyboard-operable disclosure', async () => {
    const result = await scanPage('keyboard/pointer-only-state-ok.html');
    expectNoFinding(result.findings, { ruleId: RULE });
    expect(parityOn(result.findings, '#account-toggle')).toBeUndefined();
    expect(parityOn(result.findings, '#products-toggle')).toBeUndefined();
  });

  it('is off with keyboard.maxStateParityChecks at 0', async () => {
    const result = await scan({
      targets: [new URL('keyboard/pointer-only-state.html', await harness.baseUrl()).href],
      only: ['keyboard', 'states'],
      config: { output: { screenshots: false }, keyboard: { maxStateParityChecks: 0 } },
    });
    expectNoFinding(result.findings, { ruleId: RULE });
  });

  it('reports a cap for the rule when a page has more pointer-opened states than allowed', async () => {
    const result = await scan({
      targets: [new URL('keyboard/pointer-only-state.html', await harness.baseUrl()).href],
      only: ['keyboard', 'states'],
      config: { output: { screenshots: false }, keyboard: { maxStateParityChecks: 1 } },
    });
    expect(result.incompletePages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ engine: 'engine-keyboard', reason: 'cap', ruleId: RULE }),
      ]),
    );
  });

  it('needs the states engine: scanning with the keyboard engine alone skips the check', async () => {
    const result = await scanPage('keyboard/pointer-only-state.html', ['keyboard']);
    expectNoFinding(result.findings, { ruleId: RULE });
  });
});
