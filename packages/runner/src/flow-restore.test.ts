import type { BrowserSession, Logger, OpenedPage, Page } from '@clear-a11y/browser';
import { FLOW_LIMITS, parseFlow, type Flow, type FlowControlSeen } from '@clear-a11y/core';
import type { ReplayFlowOptions, ReplayFlowResult } from '@clear-a11y/crawler';
import {
  carriedAfter,
  createStepRestorer,
  discoveryMayReset,
  flowDeadlineExtensionMs,
  flowReplayOrder,
  flowTypes,
  mayRestore,
  mostReplaysPerViewport,
  planFlowStep,
  replayedPageProblem,
  replayShares,
  slotAllowance,
  stepReplayBudgetMs,
  stepReplays,
  type FlowReplaySlot,
  type StepRestorerInput,
} from './flow-restore.js';

const silent: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function flowOf(extra: Record<string, unknown> = {}): Flow {
  const parsed = parseFlow({
    format: 'clear-a11y-flow',
    version: 1,
    id: 'shop',
    name: 'Shop',
    start: 'https://shop.test/sign-in',
    steps: [
      { do: 'scan', state: 'sign-in' },
      { do: 'click', target: { role: 'button', name: 'Sign in' } },
      { do: 'scan', state: 'basket' },
      { do: 'click', target: { role: 'link', name: 'Check out' } },
    ],
    ...extra,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.flow;
}

const engine = (name: string, mutatesPage?: boolean, runsOnFlowSteps?: boolean) => ({
  name,
  ...(mutatesPage !== undefined ? { mutatesPage } : {}),
  ...(runsOnFlowSteps !== undefined ? { runsOnFlowSteps } : {}),
});

describe('planFlowStep', () => {
  const engines = [
    engine('engine-static', false),
    engine('engine-keyboard', true, true),
    engine('engine-states'),
    engine('engine-visual', undefined, true),
    engine('engine-at', undefined, true),
    engine('engine-widgets'),
    engine('engine-voice', false),
    engine('ai-judges', false),
    engine('persona-keyboard-only', true, true),
  ];
  const names = (list: { name: string }[]) => list.map((e) => e.name);
  const slotNames = <S extends { name: string }>(
    slots: FlowReplaySlot<{ name: string }, S>[],
  ): string[] =>
    slots.map((s) =>
      s.kind === 'engine' ? s.engine.name : s.kind === 'step' ? s.step.name : 'discovery',
    );
  const shares = (slots: { share: number }[]) => slots.map((s) => s.share);

  it('runs read-only engines live and gives one replay each to engines that change the page', () => {
    const plan = planFlowStep(engines, FLOW_LIMITS.defaultReplaysPerScan);
    expect(names(plan.live)).toEqual(['engine-static', 'engine-voice']);
    expect(slotNames(plan.slots)).toEqual(['engine-keyboard', 'engine-visual', 'engine-at']);
    expect(shares(plan.slots)).toEqual([0, 0, 0]);
    // Engines that change the page without runsOnFlowSteps, and engines that send page content
    // to a model, never run at a flow step.
    expect(names(plan.notRun)).toEqual([
      'engine-states',
      'engine-widgets',
      'ai-judges',
      'persona-keyboard-only',
    ]);
  });

  it('leaves the engines past the replay limit not run, in engine order', () => {
    const plan = planFlowStep(engines, 1);
    expect(slotNames(plan.slots)).toEqual(['engine-keyboard']);
    expect(names(plan.notRun)).toContain('engine-visual');
    expect(names(plan.notRun)).toContain('engine-at');
  });

  it('runs no engine that changes the page with "restore": "none"', () => {
    const plan = planFlowStep(engines, stepReplays(flowOf({ restore: 'none' }), 2, 3).replays);
    expect(plan.slots).toEqual([]);
    expect(names(plan.live)).toEqual(['engine-static', 'engine-voice']);
    expect(names(plan.notRun)).toContain('engine-keyboard');
  });
});

describe('replay allocation (ADR 0035, Amendment 2)', () => {
  // The default engines as the registry orders them, now that engine-states and engine-widgets
  // run on flow steps.
  const defaults = [
    engine('engine-static', false),
    engine('engine-keyboard', true, true),
    engine('engine-states', true, true),
    engine('engine-visual', true, true),
    engine('engine-at', true, true),
    engine('engine-widgets', true, true),
    engine('engine-voice', false),
  ];
  const steps = [{ name: 'hover-links' }, { name: 'tab-walk-zoom' }, { name: 'bypass-navigation' }];
  const names = (list: { name: string }[]) => list.map((e) => e.name);
  const slotNames = (slots: FlowReplaySlot<{ name: string }, { name: string }>[]): string[] =>
    slots.map((s) =>
      s.kind === 'engine' ? s.engine.name : s.kind === 'step' ? s.step.name : 'discovery',
    );

  it('orders keyboard, visual and at first, then states, then widgets', () => {
    expect(names(flowReplayOrder(defaults.filter((e) => e.runsOnFlowSteps)))).toEqual([
      'engine-keyboard',
      'engine-visual',
      'engine-at',
      'engine-states',
      'engine-widgets',
    ]);
    // Other engines keep their engine order, before the two late ones.
    expect(
      names(
        flowReplayOrder([engine('engine-widgets'), engine('engine-x'), engine('engine-states')]),
      ),
    ).toEqual(['engine-x', 'engine-states', 'engine-widgets']);
  });

  it('changes nothing with the default 3: keyboard, visual and at run, the rest are listed', () => {
    const plan = planFlowStep(defaults, 3, { discovery: true, steps });
    expect(slotNames(plan.slots)).toEqual(['engine-keyboard', 'engine-visual', 'engine-at']);
    expect(plan.slots.map((s) => s.share)).toEqual([0, 0, 0]);
    expect(names(plan.notRun)).toEqual(['engine-states', 'engine-widgets']);
    expect(plan.discoveryNotRun).toBe(true);
    expect(names(plan.stepsNotRun)).toEqual(['hover-links', 'tab-walk-zoom', 'bypass-navigation']);
  });

  it('gives first pages in order, then state discovery, then the joined checks', () => {
    const plan = planFlowStep(defaults, 7, { discovery: true, steps });
    expect(slotNames(plan.slots)).toEqual([
      'engine-keyboard',
      'engine-visual',
      'engine-at',
      'engine-states',
      'engine-widgets',
      'discovery',
      'hover-links',
    ]);
    expect(plan.slots.map((s) => s.share)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(plan.discoveryNotRun).toBe(false);
    expect(names(plan.stepsNotRun)).toEqual(['tab-walk-zoom', 'bypass-navigation']);
  });

  it('shares the replays left after the first pages equally, the remainder to the first', () => {
    const plan = planFlowStep(defaults, 20, { discovery: true, steps });
    expect(plan.slots).toHaveLength(9);
    // 20 - 9 first pages = 11 left: 1 each, and 2 more to the first two.
    expect(plan.slots.map((s) => s.share)).toEqual([2, 2, 1, 1, 1, 1, 1, 1, 1]);
    const total = plan.slots.reduce((n, s) => n + 1 + s.share, 0);
    expect(total).toBe(20);
  });

  it('runs nothing that changes the page with a limit of 0', () => {
    const plan = planFlowStep(defaults, 0, { discovery: true, steps });
    expect(plan.slots).toEqual([]);
    expect(names(plan.notRun)).toContain('engine-keyboard');
    expect(plan.discoveryNotRun).toBe(true);
    expect(plan.stepsNotRun).toHaveLength(3);
  });

  it('uses every replay of the 50 most', () => {
    const plan = planFlowStep(defaults, FLOW_LIMITS.maxReplaysPerScan, { discovery: true, steps });
    expect(FLOW_LIMITS.maxReplaysPerScan).toBe(50);
    expect(plan.slots.reduce((n, s) => n + 1 + s.share, 0)).toBe(50);
    // 50 - 9 = 41: 4 each, and 5 more to the first five.
    expect(plan.slots.map((s) => s.share)).toEqual([5, 5, 5, 5, 5, 4, 4, 4, 4]);
  });

  it('splits shares by a pure rule', () => {
    expect(replayShares(0, 10)).toEqual([]);
    expect(replayShares(3, 3)).toEqual([0, 0, 0]);
    expect(replayShares(3, 2)).toEqual([0, 0, 0]);
    expect(replayShares(4, 10)).toEqual([2, 2, 1, 1]);
  });

  it('passes a share left unused to the next slot', () => {
    // keyboard: first page and share 2, used only its first page.
    const first = slotAllowance(2, 0);
    expect(first).toBe(3);
    const carried = carriedAfter(first, 1);
    expect(carried).toBe(2);
    // visual: its own first page and share 1, plus the 2 keyboard left.
    expect(slotAllowance(1, carried)).toBe(4);
    expect(carriedAfter(4, 9)).toBe(0);
  });

  it('lets a slot restore only within its allowance, while the step has replays left', () => {
    expect(mayRestore(1, 3, 10)).toBe(true);
    expect(mayRestore(3, 3, 10)).toBe(false);
    expect(mayRestore(1, 3, 0)).toBe(false);
  });

  it('keeps the replays the kept states need before discovery resets again', () => {
    // 9 left in its allowance, 4 per state (its page, keyboard, visual, at).
    expect(discoveryMayReset(9, 4, 2)).toBe(true);
    expect(discoveryMayReset(8, 4, 2)).toBe(false);
    expect(discoveryMayReset(1, 4, 0)).toBe(true);
    expect(discoveryMayReset(0, 4, 0)).toBe(false);
  });

  it('counts the most replays a flow may make, for the log before the run', () => {
    // Two scan steps, neither after a commit-like step: 10 replays each.
    expect(mostReplaysPerViewport(flowOf(), 10)).toBe(20);
    expect(mostReplaysPerViewport(flowOf({ restore: 'none' }), 10)).toBe(0);
    expect(flowTypes(flowOf())).toBe(false);
    expect(
      flowTypes(
        flowOf({
          steps: [
            { do: 'type', target: { label: 'Search' }, value: 'socks' },
            { do: 'scan', state: 'basket' },
          ],
        }),
      ),
    ).toBe(true);
  });
});

describe('replay budget', () => {
  it('allows 3 replays per scan step unless the flow says "restore": "none"', () => {
    expect(FLOW_LIMITS.defaultReplaysPerScan).toBe(3);
    expect(stepReplays(flowOf(), 2, FLOW_LIMITS.defaultReplaysPerScan)).toEqual({ replays: 3 });
    expect(stepReplays(flowOf({ restore: 'replay' }), 2, 3)).toEqual({ replays: 3 });
    expect(stepReplays(flowOf({ restore: 'none' }), 2, 3)).toEqual({
      replays: 0,
      skipped: 'the flow sets "restore": "none"',
    });
  });

  const placeOrder = (extra: Record<string, unknown> = {}) =>
    flowOf({
      steps: [
        { do: 'scan', state: 'review' },
        { do: 'click', target: { role: 'button', name: 'Place order' } },
        { do: 'waitFor', text: 'Thank you' },
        { do: 'scan', state: 'confirmation' },
      ],
      ...extra,
    });

  it('makes no replays by default after a step that presses a commit-like control', () => {
    const plan = stepReplays(placeOrder(), 3, FLOW_LIMITS.defaultReplaysPerScan);
    expect(plan.replays).toBe(0);
    expect(plan.skipped).toContain('step 2');
    expect(plan.skipped).toContain('Place order');
    expect(plan.skipped).toContain('"restore": "replay"');
    // The scan step before the order is replayed as usual.
    expect(stepReplays(placeOrder(), 0, 3)).toEqual({ replays: 3 });
  });

  it('replays anyway when the flow file sets "restore": "replay"', () => {
    expect(stepReplays(placeOrder({ restore: 'replay' }), 3, 3)).toEqual({ replays: 3 });
  });

  it('counts clicks and presses on a commit-like target, by name, label or text', () => {
    const at = (target: Record<string, unknown>, kind = 'click') =>
      stepReplays(
        flowOf({
          steps: [
            kind === 'press' ? { do: 'press', key: 'Enter', target } : { do: 'click', target },
            { do: 'scan', state: 'after' },
          ],
        }),
        1,
        3,
      ).replays;
    expect(at({ role: 'link', name: 'Check out' })).toBe(0);
    expect(at({ text: 'Pay now' })).toBe(0);
    expect(at({ role: 'button', name: 'Delete my account' }, 'press')).toBe(0);
    // Whole words engine-at's probes treat as unsafe, plus confirm, reserve and book.
    for (const name of [
      'Place your order',
      'Submit payment',
      'Submit',
      'Send',
      'Confirm booking',
      'Reserve',
      'Book a table',
      'Clear basket',
      'Cancel',
    ]) {
      expect(at({ role: 'button', name }), name).toBe(0);
    }
    // Not commit-like.
    expect(at({ role: 'button', name: 'Sign in' })).toBe(3);
    expect(at({ role: 'link', name: 'Payment details' })).toBe(3);
    expect(at({ role: 'button', name: 'Continue' }, 'press')).toBe(3);
  });

  it('fails closed for steps whose effect it cannot see', () => {
    const after = (step: Record<string, unknown>, seen?: Map<number, FlowControlSeen>) =>
      stepReplays(flowOf({ steps: [step, { do: 'scan', state: 'after' }] }), 1, 3, seen);
    // A css target with no name read in the live run.
    const css = after({ do: 'click', target: { css: '#go' } });
    expect(css.replays).toBe(0);
    expect(css.skipped).toContain('name could not be read');
    // A key press with no target goes to whatever has focus.
    const loose = after({ do: 'press', key: 'Enter' });
    expect(loose.replays).toBe(0);
    expect(loose.skipped).toContain('without a target');
    expect(after({ do: 'press', key: 'Tab' }).replays).toBe(0);
    // Enter or Space in a form field submits the form.
    for (const target of [{ label: 'Search' }, { role: 'combobox', name: 'Country' }]) {
      const field = after({ do: 'press', key: 'Enter', target });
      expect(field.replays).toBe(0);
      expect(field.skipped).toContain('form field');
    }
    expect(
      after(
        { do: 'press', key: 'Space', target: { css: '#q' } },
        new Map([[0, { name: 'Search', field: true }]]),
      ).replays,
    ).toBe(0);
    // Keys that activate nothing are harmless on a target.
    expect(after({ do: 'press', key: 'Escape', target: { label: 'Search' } }).replays).toBe(3);
    // Any of them is replayed when the file asks for it.
    expect(
      stepReplays(
        flowOf({
          steps: [
            { do: 'press', key: 'Enter' },
            { do: 'scan', state: 'after' },
          ],
          restore: 'replay',
        }),
        1,
        3,
      ).replays,
    ).toBe(3);
  });

  it('judges a step by the name the live run read from the control it pressed', () => {
    const after = (seen: FlowControlSeen) =>
      stepReplays(
        flowOf({
          steps: [
            { do: 'click', target: { css: '#go' } },
            { do: 'scan', state: 'after' },
          ],
        }),
        1,
        3,
        new Map([[0, seen]]),
      );
    expect(after({ name: 'Place order', field: false }).replays).toBe(0);
    expect(after({ name: 'Pl\u200bace ord\u00ader', field: false }).replays).toBe(0);
    expect(after({ name: 'Show more', field: false }).replays).toBe(3);
    expect(after({ field: false }).replays).toBe(0);
    // A harmless file name doesn't hide a commit-like name read from the page.
    expect(
      stepReplays(
        flowOf({
          steps: [
            { do: 'click', target: { text: 'Next' } },
            { do: 'scan', state: 'after' },
          ],
        }),
        1,
        3,
        new Map([[0, { name: 'Next | Confirm and pay', field: false }]]),
      ).replays,
    ).toBe(0);
  });

  it("gives each step's replays their own budget, outside the flow's deadline", () => {
    expect(stepReplayBudgetMs(3, 30_000)).toBe(90_000);
    expect(stepReplayBudgetMs(0, 30_000)).toBe(0);
    // A step that took 100 s with 3 replays moves the flow's deadline by the 70 s past its own 30 s.
    expect(flowDeadlineExtensionMs(100_000, 3, 30_000)).toBe(70_000);
    // At most the replay budget plus one more engine run.
    expect(flowDeadlineExtensionMs(500_000, 3, 30_000)).toBe(120_000);
    // No replays: the step's time is the flow's own.
    expect(flowDeadlineExtensionMs(100_000, 0, 30_000)).toBe(0);
    expect(flowDeadlineExtensionMs(10_000, 3, 30_000)).toBe(0);
  });

  it('accepts a replayed page only on an allowed origin at the address the flow reached', () => {
    const allowed = ['https://shop.test'];
    expect(
      replayedPageProblem('https://shop.test/basket#top', 'https://shop.test/basket', allowed),
    ).toBeUndefined();
    expect(
      replayedPageProblem('https://shop.test/sign-in', 'https://shop.test/basket', allowed),
    ).toContain('another address');
    expect(
      replayedPageProblem('https://evil.test/basket', 'https://shop.test/basket', allowed),
    ).toContain('https://evil.test');
  });
});

/** A browser session whose pages are fakes that report `url` and count closes. */
function fakeSession(url: string) {
  const opened: { page: Page; closed: boolean }[] = [];
  const session: Pick<BrowserSession, 'newPage'> = {
    async newPage() {
      const entry = { page: { url: () => url } as unknown as Page, closed: false };
      opened.push(entry);
      const o: OpenedPage = {
        page: entry.page,
        context: {} as OpenedPage['context'],
        close: async () => {
          entry.closed = true;
        },
      };
      return o;
    },
  };
  return { session, opened };
}

function restorerFor(
  overrides: Partial<StepRestorerInput> & Pick<StepRestorerInput, 'session'>,
  replay: (page: Page, flow: Flow, options: ReplayFlowOptions) => Promise<ReplayFlowResult>,
) {
  return createStepRestorer({
    flow: flowOf(),
    index: 2,
    viewport: { name: 'desktop', width: 1280, height: 800 },
    stepUrl: 'https://shop.test/basket',
    values: new Map(),
    allowedOrigins: ['https://shop.test'],
    limit: 3,
    log: silent,
    replay,
    // The fake pages have no routes: the real guard is tested in @clear-a11y/browser.
    guard: async () => undefined,
    prepare: async () => undefined,
    ...overrides,
  });
}

describe('createStepRestorer', () => {
  it('replays the steps before the scan step, at most 3 times, and closes every context', async () => {
    const { session, opened } = fakeSession('https://shop.test/basket');
    const replayed: number[] = [];
    const restorer = restorerFor({ session }, async (_page, flow) => {
      replayed.push(flow.steps.length);
      return { ok: true };
    });
    const pages = [
      await restorer.restore(),
      await restorer.restore(),
      await restorer.restore(),
      await restorer.restore(),
    ];
    expect(pages.filter(Boolean)).toHaveLength(3);
    expect(pages[3]).toBeUndefined();
    // Only the first two steps (scan "sign-in" and the click) are replayed for step 3.
    expect(replayed).toEqual([2, 2, 2]);
    expect(restorer.left).toBe(0);
    expect(opened).toHaveLength(3);
    await restorer.close();
    expect(opened.every((o) => o.closed)).toBe(true);
  });

  it("drops a replayed page that left the step's address or the allowed origins", async () => {
    const { session } = fakeSession('https://shop.test/basket');
    const restorer = restorerFor({ session }, async () => ({ ok: true }));
    const at = (url: string) => ({ url: () => url }) as unknown as Page;
    expect(restorer.pageProblem(at('https://shop.test/basket#top'))).toBeUndefined();
    expect(restorer.pageProblem(at('https://shop.test/orders'))).toContain('another address');
    expect(restorer.pageProblem(at('https://evil.test/basket'))).toContain('https://evil.test');
  });

  it('opens nothing with "restore": "none" or after the step finished', async () => {
    const { session, opened } = fakeSession('https://shop.test/basket');
    const replay = vi.fn(async (): Promise<ReplayFlowResult> => ({ ok: true }));
    const none = restorerFor({ session, limit: 0 }, replay);
    expect(await none.restore()).toBeUndefined();
    const later = restorerFor({ session }, replay);
    await later.close();
    expect(await later.restore()).toBeUndefined();
    expect(later.left).toBe(0);
    expect(opened).toEqual([]);
    expect(replay).not.toHaveBeenCalled();
  });

  it('closes a replay that failed or ended somewhere else at once, and counts it', async () => {
    const elsewhere = fakeSession('https://shop.test/sign-in');
    const moved = restorerFor({ session: elsewhere.session }, async () => ({ ok: true }));
    expect(await moved.restore()).toBeUndefined();
    expect(elsewhere.opened[0]?.closed).toBe(true);
    expect(moved.used).toBe(1);
    expect(moved.failures[0]).toContain('another address');

    const failing = fakeSession('https://shop.test/basket');
    const broken = restorerFor({ session: failing.session }, async () => ({
      ok: false,
      step: 1,
      reason: 'no visible element matches button "Sign in"',
    }));
    expect(await broken.restore()).toBeUndefined();
    expect(failing.opened[0]?.closed).toBe(true);
    expect(broken.failures[0]).toBe('step 2: no visible element matches button "Sign in"');
  });

  it('counts failed replays apart from used ones, for the step record', async () => {
    const failing = fakeSession('https://shop.test/basket');
    let n = 0;
    const restorer = restorerFor({ session: failing.session }, async () =>
      n++ === 0 ? { ok: false, step: 1, reason: 'timed out' } : { ok: true },
    );
    expect(await restorer.restore()).toBeUndefined();
    expect(await restorer.restore()).toBeDefined();
    expect(restorer.used).toBe(2);
    expect(restorer.failed).toBe(1);
    await restorer.close();
  });

  it('guards every replayed page after its journey, before anything uses it', async () => {
    const { session } = fakeSession('https://shop.test/basket');
    const order: string[] = [];
    let block: (() => void) | undefined;
    const restorer = restorerFor(
      {
        session,
        prepare: async () => {
          order.push('prepare');
        },
        guard: async (_page, allowed, onBlocked) => {
          order.push(`guard ${allowed.join(' ')}`);
          block = onBlocked;
        },
      },
      async () => {
        order.push('journey');
        return { ok: true };
      },
    );
    expect(await restorer.restore()).toBeDefined();
    expect(order).toEqual([
      'prepare',
      'journey',
      'guard https://shop.test/basket https://shop.test/basket',
    ]);
    // What the guard stops on a replay is counted for the scan.
    expect(restorer.blocked).toBe(0);
    block?.();
    block?.();
    expect(restorer.blocked).toBe(2);
    await restorer.close();
  });

  it('never hands out a replay the guard could not be set on, and blocks service workers', async () => {
    const opened: Array<{ closed: boolean; options: unknown }> = [];
    const session: Pick<BrowserSession, 'newPage'> = {
      async newPage(_viewport, options) {
        const entry = { closed: false, options };
        opened.push(entry);
        return {
          page: { url: () => 'https://shop.test/basket' } as unknown as Page,
          context: {} as OpenedPage['context'],
          close: async () => {
            entry.closed = true;
          },
        };
      },
    };
    const restorer = restorerFor(
      {
        session,
        guard: async () => {
          throw new Error('route failed');
        },
      },
      async () => ({ ok: true }),
    );
    expect(await restorer.restore()).toBeUndefined();
    expect(restorer.failures[0]).toContain('request guard');
    expect(opened[0]?.closed).toBe(true);
    expect(opened[0]?.options).toMatchObject({ blockServiceWorkers: true });
  });

  it('closes a released replay at once and only once', async () => {
    const { session, opened } = fakeSession('https://shop.test/basket');
    const restorer = restorerFor({ session }, async () => ({ ok: true }));
    const page = await restorer.restore();
    expect(page).toBeDefined();
    await restorer.release(page as Page);
    expect(opened[0]?.closed).toBe(true);
    // Releasing it again, or a page the restorer never opened, does nothing.
    await restorer.release(page as Page);
    await restorer.release({ url: () => 'x' } as unknown as Page);
    expect(restorer.used).toBe(1);
    await restorer.close();
  });

  it('starts no replay once the flow is out of time or the scan was stopped', async () => {
    const { session, opened } = fakeSession('https://shop.test/basket');
    const replay = async (): Promise<ReplayFlowResult> => ({ ok: true });
    const late = restorerFor({ session, budgetMs: 0, now: () => 2_000 }, replay);
    expect(await late.restore()).toBeUndefined();
    expect(late.failures).toEqual(['the flow ran out of time (timeoutMs)']);
    const controller = new AbortController();
    controller.abort();
    const stopped = restorerFor({ session, signal: controller.signal }, replay);
    expect(await stopped.restore()).toBeUndefined();
    expect(opened).toEqual([]);
  });

  it('starts the replay clock when the live engines are done, not when the step began', async () => {
    const { session } = fakeSession('https://shop.test/basket');
    let clock = 0;
    const deadlines: Array<number | undefined> = [];
    const restorer = restorerFor(
      { session, budgetMs: 30_000, now: () => clock },
      async (_p, _f, o) => {
        deadlines.push(o.deadline);
        return { ok: true };
      },
    );
    // The live engines took 25 s: the replays still get their whole 30 s from here.
    clock = 25_000;
    restorer.start();
    clock = 50_000;
    expect(await restorer.restore()).toBeDefined();
    clock = 54_000;
    expect(await restorer.restore()).toBeDefined();
    expect(deadlines).toEqual([55_000, 55_000]);
    clock = 55_000;
    expect(await restorer.restore()).toBeUndefined();
    expect(restorer.failures).toContain('the flow ran out of time (timeoutMs)');
    await restorer.close();
  });

  it('passes the flow guards to every replay', async () => {
    const { session } = fakeSession('https://shop.test/basket');
    const values = new Map([[1, 'typed']]);
    const controller = new AbortController();
    let seen: ReplayFlowOptions | undefined;
    const restorer = restorerFor(
      { session, values, budgetMs: 50_000, signal: controller.signal, now: () => 0 },
      async (_page, _flow, options) => {
        seen = options;
        return { ok: true };
      },
    );
    await restorer.restore();
    expect(seen?.allowedOrigins).toEqual(['https://shop.test']);
    expect(seen?.values).toBe(values);
    expect(seen?.deadline).toBe(50_000);
    expect(seen?.signal).toBe(controller.signal);
    await restorer.close();
  });

  it('closes a replay still running when the step ends', async () => {
    const { session, opened } = fakeSession('https://shop.test/basket');
    let started: () => void = () => undefined;
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    let finish: () => void = () => undefined;
    const restorer = restorerFor(
      { session },
      () =>
        new Promise<ReplayFlowResult>((resolve) => {
          finish = () => resolve({ ok: true });
          started();
        }),
    );
    const pending = restorer.restore();
    // The journey is running when the step ends.
    await running;
    const closing = restorer.close();
    finish();
    await closing;
    expect(await pending).toBeUndefined();
    expect(opened.every((o) => o.closed)).toBe(true);
  });

  it('does not wait forever on a replay that never ends once its context is closed', async () => {
    vi.useFakeTimers();
    try {
      const { session, opened } = fakeSession('https://shop.test/basket');
      let started: () => void = () => undefined;
      const running = new Promise<void>((resolve) => {
        started = resolve;
      });
      const restorer = restorerFor({ session }, () => {
        started();
        return new Promise<ReplayFlowResult>(() => undefined);
      });
      void restorer.restore();
      await running;
      let done = false;
      const closing = restorer.close().then(() => {
        done = true;
      });
      // Its context is closed at once; the step then waits a bounded time, not forever.
      await vi.advanceTimersByTimeAsync(0);
      expect(opened.every((o) => o.closed)).toBe(true);
      await vi.advanceTimersByTimeAsync(5_000);
      await closing;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
