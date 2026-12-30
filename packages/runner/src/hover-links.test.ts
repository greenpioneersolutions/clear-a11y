import type { Engine, PageContext } from '@clear-a11y/browser';
import { createFinding } from '@clear-a11y/core';
import type { HoverLinkMenu } from '@clear-a11y/engine-keyboard';
import {
  createHoverLinkCheck,
  HOVER_LINK_RULE_ID,
  hoverLinkCheckEnabled,
  hoverStepBudgetMs,
  stepsWorthRunning,
  type CrossEngineStep,
  type HoverLinkCheckDeps,
} from './hover-links.js';

const menu: HoverLinkMenu = {
  trigger: '#nav-services',
  triggerName: 'Services',
  links: [{ selector: '#sub-web', name: 'Web design', href: 'https://a.test/web' }],
};

const ctxIn = (state: string, reportIncomplete = vi.fn()): PageContext =>
  ({
    url: 'https://a.test/',
    state,
    viewport: { name: 'desktop', width: 1280, height: 800 },
    config: { timeoutMs: 120_000 },
    reportIncomplete,
  }) as unknown as PageContext;

const finding = (ctx: PageContext) =>
  createFinding({
    ruleId: HOVER_LINK_RULE_ID,
    wcag: ['2.1.1'],
    tier: 'likely',
    confidence: 0.8,
    engine: 'engine-keyboard',
    page: { url: ctx.url, state: ctx.state },
    target: { selector: '#nav-services' },
    message: 'test',
  });

describe('createHoverLinkCheck', () => {
  it('hands the links engine-states saw on hover to engine-keyboard', async () => {
    const deps: HoverLinkCheckDeps = {
      precheck: async () => true,
      discover: vi.fn(async () => ({ menus: [menu], cut: false })),
      check: vi.fn(async (ctx: PageContext) => [finding(ctx)]),
    };
    const step = createHoverLinkCheck(deps);
    const ctx = ctxIn('default');
    const findings = await step.run(ctx);
    expect(step.name).toBe('engine-keyboard');
    expect(step.mutatesPage).toBe(true);
    expect(deps.discover).toHaveBeenCalledWith(ctx, 8_000);
    expect(deps.check).toHaveBeenCalledWith(ctx, [menu], expect.any(Number));
    expect(findings.map((f) => f.ruleId)).toEqual([HOVER_LINK_RULE_ID]);
  });

  it('skips the keyboard half when hovering showed no links', async () => {
    const deps: HoverLinkCheckDeps = {
      precheck: async () => true,
      discover: async () => ({ menus: [], cut: false }),
      check: vi.fn(async () => []),
    };
    expect(await createHoverLinkCheck(deps).run(ctxIn('default'))).toEqual([]);
    expect(deps.check).not.toHaveBeenCalled();
  });

  it('runs in the default state only', async () => {
    const deps: HoverLinkCheckDeps = {
      precheck: async () => true,
      discover: vi.fn(async () => ({ menus: [menu], cut: false })),
      check: vi.fn(async () => []),
    };
    expect(await createHoverLinkCheck(deps).run(ctxIn('menu:open#nav'))).toEqual([]);
    expect(deps.discover).not.toHaveBeenCalled();
  });

  it('reports this rule incomplete when hovering ran out of time (ADR 0026)', async () => {
    const report = vi.fn();
    const deps: HoverLinkCheckDeps = {
      precheck: async () => true,
      discover: async () => ({ menus: [], cut: true }),
      check: async () => [],
    };
    await createHoverLinkCheck(deps).run(ctxIn('default', report));
    expect(report).toHaveBeenCalledWith('time-budget', { ruleId: HOVER_LINK_RULE_ID });
  });

  it('runs at a recorded flow step and names itself for the step’s record (ADR 0035, Amendment 2)', async () => {
    const deps: HoverLinkCheckDeps = {
      precheck: async () => true,
      discover: vi.fn(async () => ({ menus: [menu], cut: false })),
      check: vi.fn(async (ctx: PageContext) => [finding(ctx)]),
    };
    const step = createHoverLinkCheck(deps);
    const flow = {
      ...ctxIn('shop/basket'),
      stateMeta: { kind: 'flow' },
      flowStep: true,
    } as unknown as PageContext;
    expect(step.runsOnFlowSteps).toBe(true);
    expect(step.flowName).toBe('hover-links');
    expect(step.ruleIds).toEqual([HOVER_LINK_RULE_ID]);
    expect(await step.worthRunning(flow)).toBe(true);
    expect((await step.run(flow)).map((f) => f.page.state)).toEqual(['shop/basket']);
  });

  it('reports a cap, and skips the keyboard half, when a hover left a flow step with no replay left', async () => {
    const report = vi.fn();
    const deps: HoverLinkCheckDeps = {
      precheck: async () => true,
      discover: async () => ({ menus: [menu], cut: false, capped: true }),
      check: vi.fn(async () => []),
    };
    const flow = {
      ...ctxIn('shop/basket', report),
      stateMeta: { kind: 'flow' },
      flowStep: true,
    } as unknown as PageContext;
    expect(await createHoverLinkCheck(deps).run(flow)).toEqual([]);
    expect(deps.check).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith('cap', { ruleId: HOVER_LINK_RULE_ID });
  });
});

describe("the step's cost", () => {
  it('has a budget of a quarter of timeoutMs, at most 20 seconds', () => {
    expect(hoverStepBudgetMs(120_000)).toBe(20_000);
    expect(hoverStepBudgetMs(30_000)).toBe(7_500);
  });

  it('is worth a page load only in the default state, when the page has a hover trigger', async () => {
    const precheck = vi.fn(async () => false);
    const deps: HoverLinkCheckDeps = { precheck, discover: vi.fn(), check: vi.fn() };
    const step = createHoverLinkCheck(deps);
    expect(await step.worthRunning(ctxIn('default'))).toBe(false);
    precheck.mockResolvedValue(true);
    expect(await step.worthRunning(ctxIn('default'))).toBe(true);
    expect(await step.worthRunning(ctxIn('menu:open#nav'))).toBe(false);
    expect(deps.discover).not.toHaveBeenCalled();
  });

  it('keeps a step whose pre-check failed, so the step reports the error itself', async () => {
    const step = (worth: () => Promise<boolean>): CrossEngineStep => ({
      name: 'engine-keyboard',
      worthRunning: worth,
      run: async () => [],
    });
    const yes = step(async () => true);
    const no = step(async () => false);
    const broken = step(async () => {
      throw new Error('page closed');
    });
    expect(await stepsWorthRunning([yes, no, broken], ctxIn('default'))).toEqual([yes, broken]);
  });

  it('reports the rule incomplete when hovering left no time for the keyboard half', async () => {
    vi.useFakeTimers();
    try {
      const report = vi.fn();
      const deps: HoverLinkCheckDeps = {
        precheck: async () => true,
        discover: async () => {
          vi.advanceTimersByTime(25_000);
          return { menus: [menu], cut: false };
        },
        check: vi.fn(async () => []),
      };
      expect(await createHoverLinkCheck(deps).run(ctxIn('default', report))).toEqual([]);
      expect(deps.check).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledWith('time-budget', { ruleId: HOVER_LINK_RULE_ID });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('hoverLinkCheckEnabled', () => {
  const engine = (name: string): Engine => ({ name, run: async () => [] });

  it('needs both the states and the keyboard engine', () => {
    const both = [engine('engine-keyboard'), engine('engine-states')];
    expect(hoverLinkCheckEnabled(both, true)).toBe(true);
    expect(hoverLinkCheckEnabled(both, false)).toBe(false);
    expect(hoverLinkCheckEnabled([engine('engine-keyboard')], true)).toBe(false);
    expect(hoverLinkCheckEnabled([engine('engine-states')], true)).toBe(false);
  });
});
