import { expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { createScanner, scan } from '../src/index.js';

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

describe('keyboard parity for paths several steps deep (integration, #193)', () => {
  /** The page's parity metric from the runner's per-page result. */
  const parityOf = async (page: string) => {
    const scanner = await createScanner({
      only: ['keyboard', 'states'],
      config: { output: { screenshots: false } },
    });
    try {
      return await scanner.scanUrl(new URL(page, await harness.baseUrl()).href);
    } finally {
      await scanner.close();
    }
  };

  it('replays a menu inside a tab panel with keys and reports the step the keyboard got stuck on', async () => {
    const result = await parityOf('keyboard/pointer-only-state-nested.html');
    const finding = result.findings.find(
      (f) =>
        f.ruleId === RULE && f.page.state === 'default' && f.target.selector === '#returns-actions',
    );
    expect(finding?.tier).toBe('likely');
    const data = finding?.evidence.data as
      | {
          reason: string;
          proven: boolean;
          pointerPath: { action: string; selector: string }[];
          keyboardPath: {
            stuckAtStep: number;
            stepsDone: { step: number; entry: string; keys: string[]; via: string }[];
            entry: string;
            tabWalk: string;
          };
        }
      | undefined;
    // Both paths: two clicks for the mouse; Right Arrow in the tab list, then stuck on the div.
    expect(data?.pointerPath.map((s) => s.selector)).toEqual(['#tab-returns', '#returns-actions']);
    expect(data?.keyboardPath.stuckAtStep).toBe(2);
    expect(data?.keyboardPath.stepsDone).toEqual([
      expect.objectContaining({ step: 1, entry: 'tablist', keys: ['ArrowRight'], via: 'keys' }),
    ]);
    expect(data?.keyboardPath).toMatchObject({ entry: 'none', tabWalk: 'not-run' });
    expect(data?.reason).toBe('not-focusable');
    // No Tab walk ran for a later step, so the case isn't marked proven.
    expect(data?.proven).toBe(false);
    expect(finding?.message).toMatch(
      /^After clicking "Returns", clicking "Return options" opens a menu/,
    );
    expect(result.findings.filter((f) => f.ruleId === RULE && f.tier === 'violation')).toEqual([]);
    const [parity] = result.keyboardParity ?? [];
    expect(parity).toMatchObject({ state: 'default', maxDepth: 2, complete: true });
    expect(parity?.multiStep).toMatchObject({ mouseReachable: 1, reached: 0, pointerOnly: 1 });
    // The Returns tab panel itself opens with Right Arrow.
    expect(parity?.reached).toBe(1);
    expect(parity?.mouseReachable).toBe(2);
  });

  it('counts a menu button inside a tab panel as reached, and reports nothing', async () => {
    const result = await parityOf('keyboard/pointer-only-state-nested-ok.html');
    expectNoFinding(result.findings, { ruleId: RULE });
    const [parity] = result.keyboardParity ?? [];
    expect(parity).toMatchObject({ mouseReachable: 2, reached: 2, pointerOnly: 0, complete: true });
    expect(parity?.multiStep).toMatchObject({ mouseReachable: 1, reached: 1 });
  });

  it('keeps to one-step states with keyboard.maxStateParityPaths at 0', async () => {
    const scanner = await createScanner({
      only: ['keyboard', 'states'],
      config: { output: { screenshots: false }, keyboard: { maxStateParityPaths: 0 } },
    });
    try {
      const result = await scanner.scanUrl(
        new URL('keyboard/pointer-only-state-nested.html', await harness.baseUrl()).href,
      );
      expectNoFinding(result.findings, { ruleId: RULE });
      expect(result.keyboardParity?.[0]?.multiStep.mouseReachable).toBe(0);
    } finally {
      await scanner.close();
    }
  });
});
