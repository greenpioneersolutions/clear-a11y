import type { BrowserSession, Logger, OpenedPage, Page } from '@clear-a11y/browser';
import { FLOW_LIMITS, parseFlow, type Flow } from '@clear-a11y/core';
import type { ReplayFlowOptions, ReplayFlowResult } from '@clear-a11y/crawler';
import {
  createStepRestorer,
  flowDeadlineExtensionMs,
  mayRestore,
  planFlowStep,
  replayedPageProblem,
  stepReplayBudgetMs,
  stepReplays,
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

  it('runs read-only engines live and gives one replay each to engines that change the page', () => {
    const plan = planFlowStep(engines, FLOW_LIMITS.maxReplaysPerScan);
    expect(names(plan.live)).toEqual(['engine-static', 'engine-voice']);
    expect(names(plan.replayed)).toEqual(['engine-keyboard', 'engine-visual', 'engine-at']);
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
    expect(names(plan.replayed)).toEqual(['engine-keyboard']);
    expect(names(plan.notRun)).toContain('engine-visual');
    expect(names(plan.notRun)).toContain('engine-at');
  });

  it('runs no engine that changes the page with "restore": "none"', () => {
    const plan = planFlowStep(engines, stepReplays(flowOf({ restore: 'none' }), 2, 3).replays);
    expect(plan.replayed).toEqual([]);
    expect(names(plan.live)).toEqual(['engine-static', 'engine-voice']);
    expect(names(plan.notRun)).toContain('engine-keyboard');
  });
});

describe('replay budget', () => {
  it('allows 3 replays per scan step unless the flow says "restore": "none"', () => {
    expect(FLOW_LIMITS.maxReplaysPerScan).toBe(3);
    expect(stepReplays(flowOf(), 2, FLOW_LIMITS.maxReplaysPerScan)).toEqual({ replays: 3 });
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
    const plan = stepReplays(placeOrder(), 3, FLOW_LIMITS.maxReplaysPerScan);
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
    expect(at({ label: 'Delete my account' }, 'press')).toBe(0);
    // Not commit-like, or no name to judge.
    expect(at({ role: 'button', name: 'Sign in' })).toBe(3);
    expect(at({ role: 'link', name: 'Payment details' })).toBe(3);
    expect(at({ css: '#place-order' })).toBe(3);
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

  it("keeps the replays the later engines' first pages need", () => {
    // Two engines still waiting: only a third replay may go to this engine's own restore call.
    expect(mayRestore(3, 2)).toBe(true);
    expect(mayRestore(2, 2)).toBe(false);
    expect(mayRestore(0, 0)).toBe(false);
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

  it('starts no replay once the flow is out of time or the scan was stopped', async () => {
    const { session, opened } = fakeSession('https://shop.test/basket');
    const replay = async (): Promise<ReplayFlowResult> => ({ ok: true });
    const late = restorerFor({ session, deadline: 1_000, now: () => 2_000 }, replay);
    expect(await late.restore()).toBeUndefined();
    expect(late.failures).toEqual(['the flow ran out of time (timeoutMs)']);
    const controller = new AbortController();
    controller.abort();
    const stopped = restorerFor({ session, signal: controller.signal }, replay);
    expect(await stopped.restore()).toBeUndefined();
    expect(opened).toEqual([]);
  });

  it('passes the flow guards to every replay', async () => {
    const { session } = fakeSession('https://shop.test/basket');
    const values = new Map([[1, 'typed']]);
    const controller = new AbortController();
    let seen: ReplayFlowOptions | undefined;
    const restorer = restorerFor(
      { session, values, deadline: 50_000, signal: controller.signal, now: () => 0 },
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
    let finish: () => void = () => undefined;
    const restorer = restorerFor(
      { session },
      () =>
        new Promise<ReplayFlowResult>((resolve) => {
          finish = () => resolve({ ok: true });
        }),
    );
    const pending = restorer.restore();
    // Let the fake session open its page before the step ends.
    await Promise.resolve();
    await Promise.resolve();
    const closing = restorer.close();
    finish();
    await closing;
    expect(await pending).toBeUndefined();
    expect(opened.every((o) => o.closed)).toBe(true);
  });
});
