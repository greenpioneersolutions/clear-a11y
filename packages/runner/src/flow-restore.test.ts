import type { BrowserSession, Logger, OpenedPage, Page } from '@clear-a11y/browser';
import { FLOW_LIMITS, parseFlow, type Flow, type FlowControlSeen } from '@clear-a11y/core';
import type { ClickLeaf, ReplayFlowOptions, ReplayFlowResult } from '@clear-a11y/crawler';
import {
  carriedAfter,
  createStepRestorer,
  discoveryMayReset,
  flowDeadlineExtensionMs,
  flowReplayOrder,
  flowTypes,
  journeyWanted,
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

/** No click elements recorded: every click on a journey replay declines (the replays here are fakes). */
const NO_LEAVES = new Map<number, ClickLeaf | null>();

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
    // A control inside it whose name couldn't be read (an icon-only button): fails closed.
    expect(after({ name: 'Shipment 123', field: false, nestedUnreadable: true }).replays).toBe(0);
    // A nested commit-like control counts on its own, however long the element's own name is.
    const long = 'Handmade ceramic mug in speckled blue glaze. '.repeat(20);
    expect(after({ name: long, field: false, nestedNames: ['Remove'] }).replays).toBe(0);
    expect(after({ name: long, field: false, nestedNames: ['Show details'] }).replays).toBe(3);
    // A name with no letter or digit (a glyph, a dash) is no name: the step fails closed.
    expect(after({ name: '×', field: false }).replays).toBe(0);
    expect(after({ name: ' - ', field: false }).replays).toBe(0);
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
    addStyle: async () => undefined,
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

describe('text spacing journey check in the replay plan (ADR 0035, Amendment 6)', () => {
  const defaults = [
    engine('engine-keyboard', true, true),
    engine('engine-visual', true, true),
    engine('engine-at', true, true),
  ];
  const kinds = (slots: { kind: string }[]) => slots.map((s) => s.kind);

  it('never gets a replay at the default limit or below, and is listed not run', () => {
    expect(journeyWanted(FLOW_LIMITS.defaultReplaysPerScan)).toBe(false);
    expect(journeyWanted(0)).toBe(false);
    expect(journeyWanted(FLOW_LIMITS.defaultReplaysPerScan + 1)).toBe(true);
    const plan = planFlowStep(defaults, FLOW_LIMITS.defaultReplaysPerScan, { journey: true });
    expect(kinds(plan.slots)).toEqual(['engine', 'engine', 'engine']);
    expect(plan.journeyNotRun).toBe(true);
    // Even with a single engine that leaves replays over: the default limit is never spent on it.
    const alone = planFlowStep([engine('engine-visual', true, true)], 3, { journey: true });
    expect(kinds(alone.slots)).toEqual(['engine']);
    expect(alone.journeyNotRun).toBe(true);
    // With "restore": "none" (no replays) too.
    expect(planFlowStep(defaults, 0, { journey: true }).journeyNotRun).toBe(true);
  });

  it('comes last in replay order, after the joined checks, once the limit is raised', () => {
    const steps = [{ name: 'hover-links' }];
    const plan = planFlowStep(defaults, 6, { discovery: true, steps, journey: true });
    expect(kinds(plan.slots)).toEqual([
      'engine',
      'engine',
      'engine',
      'discovery',
      'step',
      'journey',
    ]);
    expect(plan.journeyNotRun).toBe(false);
    // With 5 replays everything before it takes one each and it is left out.
    const short = planFlowStep(defaults, 5, { discovery: true, steps, journey: true });
    expect(kinds(short.slots)).not.toContain('journey');
    expect(short.journeyNotRun).toBe(true);
  });

  it('is not planned when the step is not the one it runs at', () => {
    const plan = planFlowStep(defaults, 10);
    expect(kinds(plan.slots)).not.toContain('journey');
    expect(plan.journeyNotRun).toBe(false);
  });
});

describe('createStepRestorer journey replays (ADR 0035, Amendment 6)', () => {
  const SPACING = '*{letter-spacing:0.12em!important}';

  it('cuts a journey page read to the time left, and drops it once the budget runs out', async () => {
    const { session } = fakeSession('https://shop.test/basket');
    let clock = 0;
    const restorer = restorerFor({ session, budgetMs: 1_000, now: () => clock }, async () => ({
      ok: true,
    }));
    restorer.start();
    // 60 ms left: the read is told so, and a target that never shows gives no result after them.
    clock = 940;
    const given: number[] = [];
    const slow = await restorer.journeyRead?.(async (left) => {
      given.push(left);
      return new Promise<string>(() => undefined);
    });
    expect(given).toEqual([60]);
    expect(slow).toBeUndefined();
    // Time up: the read isn't started at all.
    clock = 1_000;
    let started = false;
    expect(
      await restorer.journeyRead?.(async () => {
        started = true;
        return 'read';
      }),
    ).toBeUndefined();
    expect(started).toBe(false);
  });

  it('waits for a journey page read when the step closes, and drops what it read', async () => {
    const { session } = fakeSession('https://shop.test/basket');
    const restorer = restorerFor({ session, budgetMs: 10_000 }, async () => ({ ok: true }));
    restorer.start();
    let finished = false;
    const read = restorer.journeyRead?.(
      () =>
        new Promise<string>((resolve) =>
          setTimeout(() => {
            finished = true;
            resolve('read');
          }, 20),
        ),
    );
    await restorer.close();
    // close() waited for the read, whose result is dropped because the step is closed.
    expect(finished).toBe(true);
    expect(await read).toBeUndefined();
  });

  it('adds the style sheet before the journey, guards the page after it, and counts toward the limit', async () => {
    const { session, opened } = fakeSession('https://shop.test/basket');
    const order: string[] = [];
    const restorer = restorerFor(
      {
        session,
        limit: 2,
        prepare: async () => {
          order.push('prepare');
        },
        addStyle: async (_context, css) => {
          order.push(`style ${css}`);
        },
        guard: async (_page, allowed) => {
          order.push(`guard ${allowed.join(' ')}`);
        },
      },
      async (_page, flow) => {
        order.push(`journey ${flow.steps.length}`);
        return { ok: true };
      },
    );
    const done = await restorer.journey?.({ steps: 2, style: SPACING, clickLeaves: NO_LEAVES });
    expect(done?.completed).toBe(true);
    expect(order).toEqual([
      'prepare',
      `style ${SPACING}`,
      'journey 2',
      'guard https://shop.test/basket',
    ]);
    // The control replay has no style sheet.
    order.length = 0;
    expect((await restorer.journey?.({ steps: 1, clickLeaves: NO_LEAVES }))?.completed).toBe(true);
    expect(order).toEqual(['prepare', 'journey 1', 'guard https://shop.test/basket']);
    // Both counted: nothing is left for a third.
    expect(restorer.used).toBe(2);
    expect(await restorer.journey?.({ steps: 1, clickLeaves: NO_LEAVES })).toBeUndefined();
    expect(await restorer.restore()).toBeUndefined();
    expect(opened).toHaveLength(2);
    await restorer.close();
    expect(opened.every((o) => o.closed)).toBe(true);
  });

  it('never replays past the scan step, and passes beforeStep the replay’s page', async () => {
    const { session } = fakeSession('https://shop.test/basket');
    let ran = 0;
    let before: ((step: never, index: number) => Promise<void>) | undefined;
    const restorer = restorerFor({ session }, async (_page, flow, options) => {
      ran = flow.steps.length;
      before = options.beforeStep as typeof before;
      return { ok: true };
    });
    const seen: string[] = [];
    await restorer.journey?.({
      steps: 99,
      clickLeaves: NO_LEAVES,
      beforeStep: async (page, _step, i) => {
        seen.push(`${i} ${page.url()}`);
      },
    });
    // Step 3 of the fake flow is its second scan step: at most 2 steps are replayed before it.
    expect(ran).toBe(2);
    await before?.(undefined as never, 1);
    expect(seen).toEqual(['1 https://shop.test/basket']);
    await restorer.close();
  });

  it('returns a replay that stopped at a failed step, guarded, without the raw error', async () => {
    const { session, opened } = fakeSession('https://shop.test/basket');
    const guarded: string[] = [];
    const raw = 'locator.click: <div id="note">reader@example.test</div> intercepts pointer events';
    const restorer = restorerFor(
      {
        session,
        guard: async (_page, allowed) => {
          guarded.push(allowed.join(' '));
        },
      },
      async () => ({ ok: false, step: 1, reason: raw }),
    );
    const stopped = await restorer.journey?.({ steps: 2, style: SPACING, clickLeaves: NO_LEAVES });
    expect(stopped).toMatchObject({ completed: false, step: 1 });
    expect(guarded).toEqual(['https://shop.test/basket']);
    expect(opened[0]?.closed).toBe(false);
    expect(restorer.failed).toBe(1);
    expect(restorer.failures).toEqual(['text spacing check: a replay stopped at step 2']);
    expect(JSON.stringify(restorer.failures)).not.toContain('reader@example.test');
    if (stopped) await restorer.release(stopped.page);
    expect(opened[0]?.closed).toBe(true);
  });

  it('passes a declined click on with a fixed note, and the live run’s click elements to the replay', async () => {
    const { session } = fakeSession('https://shop.test/basket');
    const clickLeaves = new Map([[1, null]]);
    let passed: unknown;
    const restorer = restorerFor({ session, guard: async () => undefined }, async (_p, _f, o) => {
      passed = o.clickLeaves;
      return { ok: false, step: 1, reason: 'raw <b>page</b> text', declined: 'leaf' };
    });
    const stopped = await restorer.journey?.({ steps: 2, style: SPACING, clickLeaves });
    expect(passed).toBe(clickLeaves);
    expect(stopped).toMatchObject({ completed: false, step: 1, declined: 'leaf' });
    expect(restorer.failures).toEqual([
      'text spacing check: step 2 not checked: the click check declined to click (the click point is not on the element the flow’s own run clicked)',
    ]);
    if (stopped) await restorer.release(stopped.page);
    await restorer.close();
  });

  it('closes and gives nothing for a replay that left the origins, could not start or ran out of time', async () => {
    const off = fakeSession('https://evil.test/basket');
    const offRestorer = restorerFor({ session: off.session }, async () => ({
      ok: false,
      step: 1,
      reason: 'x',
    }));
    expect(
      await offRestorer.journey?.({ steps: 2, style: SPACING, clickLeaves: NO_LEAVES }),
    ).toBeUndefined();
    expect(off.opened[0]?.closed).toBe(true);

    const start = fakeSession('https://shop.test/basket');
    const startRestorer = restorerFor({ session: start.session }, async () => ({
      ok: false,
      step: -1,
      reason: 'could not open start',
    }));
    expect(
      await startRestorer.journey?.({ steps: 2, style: SPACING, clickLeaves: NO_LEAVES }),
    ).toBeUndefined();
    expect(start.opened[0]?.closed).toBe(true);

    const late = fakeSession('https://shop.test/basket');
    let clock = 0;
    const lateRestorer = restorerFor(
      { session: late.session, budgetMs: 1_000, now: () => clock },
      async () => {
        clock = 5_000;
        return { ok: false, step: 1, reason: 'the flow ran out of time (timeoutMs)' };
      },
    );
    expect(
      await lateRestorer.journey?.({ steps: 2, style: SPACING, clickLeaves: NO_LEAVES }),
    ).toBeUndefined();
    expect(late.opened[0]?.closed).toBe(true);

    const unstyled = fakeSession('https://shop.test/basket');
    const replay = vi.fn(async (): Promise<ReplayFlowResult> => ({ ok: true }));
    const styleFails = restorerFor(
      {
        session: unstyled.session,
        addStyle: async () => {
          throw new Error('no');
        },
      },
      replay,
    );
    expect(
      await styleFails.journey?.({ steps: 2, style: SPACING, clickLeaves: NO_LEAVES }),
    ).toBeUndefined();
    // No journey runs without the spacing it was asked for.
    expect(replay).not.toHaveBeenCalled();
    expect(unstyled.opened[0]?.closed).toBe(true);
  });
});
