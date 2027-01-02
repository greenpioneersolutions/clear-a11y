import type { Engine, PageContext } from '@clear-a11y/browser';
import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import { mergeStateParityOverlaps, STATE_PARITY_OVERLAPS } from './dedupe.js';
import {
  createStateParityCheck,
  pointerStatesOf,
  pointerStepsOf,
  STATE_PARITY_RULE_ID,
  stateParityBudgetMs,
  stateParityCheckEnabled,
  type StateParityDeps,
} from './state-parity.js';
import type { DiscoveredState } from './states.js';

const verify = async () => true;

const state = (over: Partial<DiscoveredState> & { kind?: string } = {}): DiscoveredState => {
  const { kind, ...rest } = over;
  return {
    id: 'menu:open#account',
    label: 'Menu opened by click on "Account"',
    meta: {
      kind: kind ?? 'menu',
      triggerSelector: '#account-toggle',
      contentSelectors: ['#account-menu'],
    },
    verify,
    action: { type: 'click', selector: '#account-toggle' },
    ...rest,
  };
};

const ctxWith = (keyboard: Record<string, unknown> = {}): PageContext =>
  ({
    url: 'https://a.test/',
    state: 'default',
    viewport: { name: 'desktop', width: 1280, height: 800 },
    config: { timeoutMs: 120_000, keyboard },
    log: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
    reportIncomplete: vi.fn(),
  }) as unknown as PageContext;

const finding = (ruleId: string, tier: Tier, selector = '#account-toggle', confidence = 0.9) =>
  createFinding({
    ruleId,
    wcag: ['2.1.1'],
    tier,
    confidence,
    engine: ruleId.startsWith('widgets/') ? 'engine-widgets' : 'engine-keyboard',
    page: { url: 'https://a.test/', state: 'default', viewport: 'desktop' },
    target: { selector },
    message: 'test',
    ...(tier === 'needs-review' ? { question: 'Is it?' } : {}),
  });

describe('pointerStepsOf', () => {
  it('takes clicks and hovers, alone or in a sequence', () => {
    expect(pointerStepsOf({ type: 'click', selector: '#a' })).toEqual([
      { action: 'click', selector: '#a' },
    ]);
    expect(pointerStepsOf({ type: 'hover', selector: '#a' })).toEqual([
      { action: 'hover', selector: '#a' },
    ]);
    expect(
      pointerStepsOf({
        type: 'sequence',
        steps: [
          { type: 'click', selector: '#tab-2' },
          { type: 'click', selector: '#menu' },
        ],
      }),
    ).toEqual([
      { action: 'click', selector: '#tab-2' },
      { action: 'click', selector: '#menu' },
    ]);
  });

  it('leaves out focus, select and submit actions, and sequences holding one', () => {
    expect(pointerStepsOf(undefined)).toBeNull();
    expect(pointerStepsOf({ type: 'focus', selector: '#a' })).toBeNull();
    expect(pointerStepsOf({ type: 'select', selector: '#a', index: 1 })).toBeNull();
    expect(pointerStepsOf({ type: 'submit', form: '#f', submit: '#s', fill: {} })).toBeNull();
    expect(
      pointerStepsOf({
        type: 'sequence',
        steps: [
          { type: 'click', selector: '#menu' },
          { type: 'select', selector: '#lang', index: 2 },
        ],
      }),
    ).toBeNull();
    expect(pointerStepsOf({ type: 'sequence', steps: [] })).toBeNull();
  });
});

describe('pointerStatesOf', () => {
  it('maps pointer-opened states to what engine-keyboard needs', () => {
    const [s] = pointerStatesOf([state()]);
    expect(s).toMatchObject({
      id: 'menu:open#account',
      kind: 'menu',
      label: 'Menu opened by click on "Account"',
      steps: [{ action: 'click', selector: '#account-toggle' }],
      content: ['#account-menu'],
    });
    expect(s?.verify).toBe(verify);
  });

  it('leaves out the default state, forms, language switches and states it cannot verify', () => {
    const states = [
      { id: 'default', meta: { kind: 'default' } },
      state({ kind: 'form-empty', id: 'form-empty#signup' }),
      state({ kind: 'language', id: 'language#fr' }),
      state({ id: 'x', verify: undefined }),
      state({ id: 'y', meta: { kind: 'menu' } }),
      state({ id: 'z', action: { type: 'focus', selector: '#tip' } }),
    ] as DiscoveredState[];
    expect(pointerStatesOf(states)).toEqual([]);
  });
});

describe('createStateParityCheck', () => {
  it('is undefined when no state was opened by the pointer', () => {
    expect(createStateParityCheck([{ id: 'default', meta: { kind: 'default' } }])).toBeUndefined();
  });

  it('hands the states to engine-keyboard with the cap and budget, and logs N of M', async () => {
    const deps: StateParityDeps = {
      check: vi.fn(async () => ({
        findings: [finding(STATE_PARITY_RULE_ID, 'likely')],
        tally: { checked: 2, reached: 1, pointerOnly: 1, unjudged: 0 },
      })),
    };
    const step = createStateParityCheck([state(), state({ id: 'b' })], deps) as Engine;
    const ctx = ctxWith();
    const findings = await step.run(ctx);
    expect(step.name).toBe('engine-keyboard');
    expect(step.mutatesPage).toBe(true);
    expect(deps.check).toHaveBeenCalledWith(ctx, expect.any(Array), {
      maxStates: 10,
      budgetMs: 20_000,
    });
    expect(findings.map((f) => f.ruleId)).toEqual([STATE_PARITY_RULE_ID]);
    expect(ctx.log.info).toHaveBeenCalledWith(
      expect.stringContaining('keyboard parity'),
      expect.objectContaining({ reached: 1, checked: 2 }),
    );
  });

  it('is off with keyboard.maxStateParityChecks at 0', async () => {
    const deps: StateParityDeps = { check: vi.fn() };
    const step = createStateParityCheck([state()], deps) as Engine;
    expect(await step.run(ctxWith({ maxStateParityChecks: 0 }))).toEqual([]);
    expect(deps.check).not.toHaveBeenCalled();
  });

  it('passes a lower cap on', async () => {
    const deps: StateParityDeps = {
      check: vi.fn(async () => ({
        findings: [],
        tally: { checked: 0, reached: 0, pointerOnly: 0, unjudged: 0 },
      })),
    };
    const step = createStateParityCheck([state()], deps) as Engine;
    await step.run(ctxWith({ maxStateParityChecks: 3 }));
    expect(deps.check).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Array),
      expect.objectContaining({ maxStates: 3 }),
    );
  });
});

describe('stateParityBudgetMs', () => {
  it('is a quarter of the page time limit, at most 20 seconds', () => {
    expect(stateParityBudgetMs(40_000)).toBe(10_000);
    expect(stateParityBudgetMs(120_000)).toBe(20_000);
  });
});

describe('stateParityCheckEnabled', () => {
  const engine = (name: string) => ({ name, run: async () => [] }) as Engine;
  it('needs the states and keyboard engines', () => {
    const both = [engine('engine-keyboard'), engine('engine-states')];
    expect(stateParityCheckEnabled(both, true)).toBe(true);
    expect(stateParityCheckEnabled(both, false)).toBe(false);
    expect(stateParityCheckEnabled([engine('engine-keyboard')], true)).toBe(false);
    expect(stateParityCheckEnabled([engine('engine-states')], true)).toBe(false);
  });
});

describe('mergeStateParityOverlaps', () => {
  const withData = (f: Finding, data: Record<string, unknown>): Finding => ({
    ...f,
    evidence: { ...f.evidence, data },
  });

  it("keeps the existing rule's finding on an equal tier, with the parity evidence", () => {
    const parityData = {
      reason: 'not-focusable',
      proven: true,
      parity: { reached: 0, checked: 2 },
    };
    const merged = mergeStateParityOverlaps([
      withData(finding('keyboard/click-not-focusable', 'likely', '#account-toggle', 0.8), {
        reason: 'click-listener',
      }),
      withData(finding(STATE_PARITY_RULE_ID, 'likely', '#account-toggle', 0.75), parityData),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.ruleId).toBe('keyboard/click-not-focusable');
    expect(merged[0]?.tier).toBe('likely');
    expect(merged[0]?.evidence.data?.['alsoReportedBy']).toEqual([STATE_PARITY_RULE_ID]);
    // The kept rule's own fields stay; the parity evidence is there whole.
    expect(merged[0]?.evidence.data?.['reason']).toBe('click-listener');
    expect(merged[0]?.evidence.data?.['keyboardParity']).toEqual(parityData);
  });

  it('never raises an existing finding: a violation stays, a likely parity finding folds into it', () => {
    const merged = mergeStateParityOverlaps([
      finding('widgets/custom-control-keyboard', 'violation', '#notify', 0.9),
      finding(STATE_PARITY_RULE_ID, 'likely', '#notify', 0.75),
    ]);
    expect(merged.map((f) => [f.ruleId, f.tier])).toEqual([
      ['widgets/custom-control-keyboard', 'violation'],
    ]);
  });

  it('keeps the parity finding when it is more severe than a question', () => {
    const merged = mergeStateParityOverlaps([
      finding('keyboard/hover-only-content', 'needs-review', '#tip', 0.55),
      finding(STATE_PARITY_RULE_ID, 'likely', '#tip', 0.75),
    ]);
    expect(merged.map((f) => f.ruleId)).toEqual([STATE_PARITY_RULE_ID]);
    expect(merged[0]?.evidence.data?.['alsoReportedBy']).toEqual(['keyboard/hover-only-content']);
  });

  it('never merges the overlapping rules with each other', () => {
    const findings: Finding[] = [
      finding('widgets/disclosure-keyboard', 'violation', '#returns-toggle'),
      finding('widgets/custom-control-keyboard', 'violation', '#returns-toggle'),
      finding(STATE_PARITY_RULE_ID, 'likely', '#elsewhere'),
    ];
    expect(mergeStateParityOverlaps(findings)).toEqual(findings);
    expect(STATE_PARITY_OVERLAPS).not.toContain(STATE_PARITY_RULE_ID);
  });

  it('leaves findings on other elements alone', () => {
    const findings = [
      finding('keyboard/click-not-focusable', 'likely', '#wishlist'),
      finding(STATE_PARITY_RULE_ID, 'likely', '#account-toggle'),
    ];
    expect(mergeStateParityOverlaps(findings)).toHaveLength(2);
  });
});
