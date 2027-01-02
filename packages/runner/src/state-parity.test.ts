import type { Engine, PageContext } from '@clear-a11y/browser';
import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import { mergeStateParityOverlaps, STATE_PARITY_OVERLAPS } from './dedupe.js';
import {
  createStateParityCheck,
  nestedRoom,
  nestedSeedsOf,
  parityMetric,
  pointerStatesOf,
  pointerStepsOf,
  STATE_PARITY_RULE_ID,
  stateParityBudgetMs,
  stateParityCheckEnabled,
  type PageKeyboardParity,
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

describe('multi-step paths (#193)', () => {
  const nested = state({
    id: 'menu:open#returns',
    label:
      'Menu opened by click on "Return options", after: Tab panel opened by click on "Returns"',
    meta: {
      kind: 'menu',
      triggerSelector: '#returns-actions',
      contentSelectors: ['#returns-menu'],
    },
    action: {
      type: 'sequence',
      steps: [
        { type: 'click', selector: '#tab-returns' },
        { type: 'click', selector: '#returns-actions' },
      ],
    },
  });
  const tally = { checked: 2, reached: 1, pointerOnly: 1, unjudged: 0 };

  it('hands engine-states the one-step states as seeds', () => {
    expect(nestedSeedsOf(pointerStatesOf([state()]))).toEqual([
      {
        id: 'menu:open#account',
        kind: 'menu',
        label: 'Menu opened by click on "Account"',
        steps: [{ type: 'click', selector: '#account-toggle' }],
        content: ['#account-menu'],
      },
    ]);
  });

  it('looks for deeper states only while the check cap has room', () => {
    const opts = { maxStateParityChecks: 10, maxStateParityPaths: 5, maxStateParityDepth: 3 };
    expect(nestedRoom(opts, 2)).toBe(5);
    expect(nestedRoom(opts, 7)).toBe(3);
    expect(nestedRoom(opts, 10)).toBe(0);
    expect(nestedRoom(opts, 12)).toBe(0);
    expect(nestedRoom({ ...opts, maxStateParityPaths: 0 }, 2)).toBe(0);
    expect(nestedRoom({ ...opts, maxStateParityDepth: 1 }, 2)).toBe(0);
  });

  it('checks the deeper states after the one-step ones, with the depth, room and half the budget', async () => {
    const deps: StateParityDeps = {
      deepen: vi.fn(async () => ({ states: [nested], cut: false })),
      check: vi.fn(async () => ({
        findings: [],
        tally,
        outcomes: [
          { state: 'menu:open#account', steps: 1, outcome: 'reached' as const },
          { state: 'menu:open#returns', steps: 2, outcome: 'pointer-only' as const },
        ],
      })),
    };
    const seen: PageKeyboardParity[] = [];
    const step = createStateParityCheck([state()], deps, (p) => seen.push(p)) as Engine;
    const ctx = ctxWith();
    await step.run(ctx);
    expect(deps.deepen).toHaveBeenCalledWith(ctx, expect.any(Array), {
      maxDepth: 3,
      maxPaths: 5,
      budgetMs: 10_000,
    });
    const checked = (deps.check as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] as {
      id: string;
      steps: unknown[];
    }[];
    expect(checked.map((s) => [s.id, s.steps.length])).toEqual([
      ['menu:open#account', 1],
      ['menu:open#returns', 2],
    ]);
    expect(seen).toEqual([
      {
        url: 'https://a.test/',
        viewport: 'desktop',
        state: 'default',
        mouseReachable: 2,
        checked: 2,
        reached: 1,
        pointerOnly: 1,
        unjudged: 0,
        multiStep: { mouseReachable: 1, checked: 1, reached: 0, pointerOnly: 1 },
        maxDepth: 2,
        complete: true,
      },
    ]);
    expect(ctx.reportIncomplete).not.toHaveBeenCalled();
  });

  it('reports the rule as cut short when the search ran out of time, and the metric as incomplete', async () => {
    const deps: StateParityDeps = {
      deepen: vi.fn(async () => ({ states: [], cut: true })),
      check: vi.fn(async () => ({
        findings: [],
        tally: { checked: 1, reached: 1, pointerOnly: 0, unjudged: 0 },
      })),
    };
    const seen: PageKeyboardParity[] = [];
    const step = createStateParityCheck([state()], deps, (p) => seen.push(p)) as Engine;
    const ctx = ctxWith();
    await step.run(ctx);
    expect(ctx.reportIncomplete).toHaveBeenCalledWith('time-budget', {
      ruleId: STATE_PARITY_RULE_ID,
    });
    expect(seen[0]?.complete).toBe(false);
  });

  it('goes on with the one-step states when the search fails', async () => {
    const deps: StateParityDeps = {
      deepen: vi.fn(async () => {
        throw new Error('boom');
      }),
      check: vi.fn(async () => ({
        findings: [],
        tally: { checked: 1, reached: 1, pointerOnly: 0, unjudged: 0 },
      })),
    };
    const step = createStateParityCheck([state()], deps) as Engine;
    const ctx = ctxWith();
    await step.run(ctx);
    expect(deps.check).toHaveBeenCalled();
    expect(ctx.reportIncomplete).toHaveBeenCalledWith('incomplete', {
      ruleId: STATE_PARITY_RULE_ID,
    });
  });

  it('does not search when the one-step states fill the cap, or with maxStateParityPaths at 0', async () => {
    const deps: StateParityDeps = {
      deepen: vi.fn(async () => ({ states: [], cut: false })),
      check: vi.fn(async () => ({
        findings: [],
        tally: { checked: 1, reached: 1, pointerOnly: 0, unjudged: 0 },
      })),
    };
    const step = createStateParityCheck([state()], deps) as Engine;
    await step.run(ctxWith({ maxStateParityChecks: 1 }));
    await step.run(ctxWith({ maxStateParityPaths: 0 }));
    expect(deps.deepen).not.toHaveBeenCalled();
  });

  it('builds the metric from the tally, counting unchecked states as incomplete', () => {
    const states = pointerStatesOf([state(), nested]);
    const m = parityMetric({
      url: 'https://a.test/',
      viewport: 'desktop',
      states,
      result: { tally: { checked: 1, reached: 1, pointerOnly: 0, unjudged: 0 } },
      searchCut: false,
    });
    expect(m).toMatchObject({
      mouseReachable: 2,
      checked: 1,
      reached: 1,
      multiStep: { mouseReachable: 1, checked: 0, reached: 0, pointerOnly: 0 },
      maxDepth: 2,
      complete: false,
    });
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
