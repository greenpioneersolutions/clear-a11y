import {
  guardReplayPage,
  prepareReplayContext,
  type BrowserSession,
  type Engine,
  type Logger,
  type OpenedPage,
  type Page,
} from '@clear-a11y/browser';
import {
  describeFlowStep,
  familyOfEngine,
  FLOW_LIMITS,
  riskyStepBefore,
  type Flow,
  type FlowControlSeen,
  type FlowStep,
  type Viewport,
} from '@clear-a11y/core';
import {
  CLICK_CHECK_REASONS,
  flowPageOriginProblem,
  replayFlow,
  type ClickDecline,
  type ClickLeaf,
  type ReplayFlowOptions,
  type ReplayFlowResult,
} from '@clear-a11y/crawler';
import { addReplayStyle } from './replay-style.js';
import { withTimeout } from './timeout.js';

/**
 * Rebuilding a recorded flow's `scan` step for the engines that change the page (ADR 0035,
 * section 4). Loading a flow step's address again usually doesn't bring the step back, so the
 * runner replays the flow from its start up to the step, in a fresh browser context, at most
 * `flows.maxReplaysPerScan` times per step and viewport (default 3, ADR 0035 Amendment 2). Every replay keeps the guards of the flow itself:
 * the allowed origins (checked before, during and after it), the flow's time budget, its abort
 * signal, and the resolved values typed only through `replayFlow`'s checks.
 */

/**
 * True for engines that send page content (DOM text, screenshots) to a model: the opt-in `ai` and
 * `persona` families. They don't run on flow steps yet (ADR 0036, section 4).
 */
export function sendsPageContent(engine: string): boolean {
  const family = familyOfEngine(engine);
  return family === 'ai' || family === 'persona';
}

type PlannedEngine = Pick<Engine, 'name' | 'mutatesPage' | 'runsOnFlowSteps'>;

/**
 * Engines that get their first page after every other engine that runs on flow steps, in this
 * order (ADR 0035, Amendment 2): keyboard, visual and the accessibility tree first (as before),
 * then the state explorer's own checks and the widget contracts, which need many more resets.
 */
export const LATE_FLOW_ENGINES: readonly string[] = ['engine-states', 'engine-widgets'];

/** Most opened states state discovery keeps at a flow step (Amendment 2). */
export const FLOW_MAX_STATES = 3;

/**
 * Something that gets replays of a flow step: an engine, state discovery, a joined check, or the
 * text spacing journey check (Amendment 6), which replays the journey itself with the spacing on.
 */
export type FlowReplaySlot<E, S> =
  | { kind: 'engine'; engine: E; share: number }
  | { kind: 'discovery'; share: number }
  | { kind: 'step'; step: S; share: number }
  | { kind: 'journey'; share: number };

/** Which engines run at a flow step, and where. */
export interface FlowStepPlan<E extends PlannedEngine, S = never> {
  /** Read-only engines, on the live flow page. */
  live: E[];
  /**
   * Engines that change the page, then state discovery, then the joined checks, each with its first
   * page (a fresh replay of the step) and its `share` of the replays left after the first pages,
   * in the order they run.
   */
  slots: FlowReplaySlot<E, S>[];
  /** Engines that don't run at the step (reported in `enginesNotRun` and `incompletePages`). */
  notRun: E[];
  /** State discovery would run here but got no first page. */
  discoveryNotRun: boolean;
  /** Joined checks that would run here but got no first page. */
  stepsNotRun: S[];
  /** The text spacing journey check would run here but gets no replay (Amendment 6). */
  journeyNotRun: boolean;
}

/**
 * Engines that run on flow steps in the order they get replays: engine order, except
 * `LATE_FLOW_ENGINES`, which come last in that list's order. Pure.
 */
export function flowReplayOrder<E extends { name: string }>(engines: readonly E[]): E[] {
  const rank = (e: E) => LATE_FLOW_ENGINES.indexOf(e.name) + 1;
  return engines
    .map((engine, i) => ({ engine, i }))
    .sort((a, b) => rank(a.engine) - rank(b.engine) || a.i - b.i)
    .map((x) => x.engine);
}

/**
 * Each of `granted` slots' share of the replays `limit` leaves after their first pages: an equal
 * share, the remainder one each to the first slots. Pure.
 */
export function replayShares(granted: number, limit: number): number[] {
  if (granted <= 0) return [];
  const left = Math.max(0, Math.floor(limit) - granted);
  const base = Math.floor(left / granted);
  const extra = left % granted;
  return Array.from({ length: granted }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * Decides what runs at a flow step (ADR 0035, section 4 and Amendment 2). Read-only engines run on
 * the live page. Engines that send page content to a model never run there, nor do engines that
 * change the page without `runsOnFlowSteps`. The rest, in `flowReplayOrder`, then state discovery
 * (`discovery`), then the joined checks worth running (`steps`, in their order), then the text
 * spacing journey check (`journey`, Amendment 6) each get their first page while `replays` lasts;
 * the replays left after the first pages are shared equally among them (`replayShares`). With
 * `replays` 0 (`"restore": "none"`, or a commit-like step before), none of them runs. The journey
 * check never gets a replay at the default limit or below (`journeyWanted`), so nothing changes
 * unless the user raises `flows.maxReplaysPerScan`. Pure.
 */
export function planFlowStep<E extends PlannedEngine, S = never>(
  engines: readonly E[],
  replays: number,
  extra: { discovery?: boolean; steps?: readonly S[]; journey?: boolean } = {},
): FlowStepPlan<E, S> {
  const plan: FlowStepPlan<E, S> = {
    live: [],
    slots: [],
    notRun: [],
    discoveryNotRun: false,
    stepsNotRun: [],
    journeyNotRun: false,
  };
  const replayed: E[] = [];
  for (const engine of engines) {
    if (sendsPageContent(engine.name)) plan.notRun.push(engine);
    else if (engine.mutatesPage === false) plan.live.push(engine);
    else if (engine.runsOnFlowSteps === true) replayed.push(engine);
    else plan.notRun.push(engine);
  }
  type Wanted =
    | { kind: 'engine'; engine: E }
    | { kind: 'discovery' }
    | { kind: 'step'; step: S }
    | { kind: 'journey' };
  const limit = Math.max(0, Math.floor(replays));
  const journey = extra.journey === true && journeyWanted(limit);
  if (extra.journey === true && !journey) plan.journeyNotRun = true;
  const wanted: Wanted[] = [
    ...flowReplayOrder(replayed).map((engine) => ({ kind: 'engine' as const, engine })),
    ...(extra.discovery ? [{ kind: 'discovery' as const }] : []),
    ...(extra.steps ?? []).map((step) => ({ kind: 'step' as const, step })),
    // Last in replay order: after the join steps (Amendment 6).
    ...(journey ? [{ kind: 'journey' as const }] : []),
  ];
  const granted = wanted.slice(0, limit);
  const shares = replayShares(granted.length, limit);
  plan.slots = granted.map((w, i) => ({ ...w, share: shares[i] ?? 0 }));
  for (const w of wanted.slice(limit)) {
    if (w.kind === 'engine') plan.notRun.push(w.engine);
    else if (w.kind === 'discovery') plan.discoveryNotRun = true;
    else if (w.kind === 'journey') plan.journeyNotRun = true;
    else plan.stepsNotRun.push(w.step);
  }
  return plan;
}

/**
 * Whether the text spacing journey check may ask for replays at a step whose limit is `limit`:
 * only above the default limit (ADR 0035, Amendment 6: "With the default limit of 3 it never gets
 * a replay"). It takes up to 2 replays, each repeating the journey (and any sign-in), so it never
 * runs unless the user raised `flows.maxReplaysPerScan`, whatever other engines are on. Pure.
 */
export function journeyWanted(limit: number): boolean {
  return limit > FLOW_LIMITS.defaultReplaysPerScan;
}

/**
 * The replays a slot may make in all: its first page, its share, and what the slots before it
 * left unused (a share left unused passes to the next). Pure.
 */
export function slotAllowance(share: number, carried: number): number {
  return 1 + Math.max(0, share) + Math.max(0, carried);
}

/** What a slot that made `used` replays passes to the next one. Pure. */
export function carriedAfter(allowance: number, used: number): number {
  return Math.max(0, allowance - used);
}

/**
 * Whether a slot's own `ctx.restore` call may replay now: it has made fewer than its allowance
 * (`slotAllowance`), and the step has replays left. Pure.
 */
export function mayRestore(usedBySlot: number, allowance: number, left: number): boolean {
  return usedBySlot < allowance && left > 0;
}

/**
 * Whether state discovery may take another replay to reset the page while it explores: only when
 * what stays in its allowance after that reset still scans every state kept so far, each needing
 * `perState` replays (its own page and one per engine that runs in opened states). Pure.
 */
export function discoveryMayReset(
  allowanceLeft: number,
  perState: number,
  statesKept: number,
): boolean {
  return allowanceLeft - 1 >= Math.max(0, perState) * Math.max(0, statesKept);
}

/**
 * The most replays a flow may make in a run at one viewport, for the log before the run: the
 * `scan` steps a replay may be made for (no `"restore": "none"`, and none of Amendment 1's
 * commit-like or unreadable steps before them, as far as the flow file shows) times the limit. The
 * live run may find a commit-like name on a control and make fewer. Pure.
 */
export function mostReplaysPerViewport(
  flow: Pick<Flow, 'restore' | 'steps'>,
  limit: number,
): number {
  let n = 0;
  flow.steps.forEach((step, index) => {
    if (step.do === 'scan') n += stepReplays(flow, index, limit).replays;
  });
  return n;
}

/** True when the flow types into a field: each replay repeats that, usually a sign-in. Pure. */
export function flowTypes(flow: Pick<Flow, 'steps'>): boolean {
  return flow.steps.some((step) => step.do === 'type');
}

/** How many replays a `scan` step may make, and why none when it may make none. */
export interface StepReplays {
  replays: number;
  /** Why no replay is made (for the log and the step's record). Never holds a typed value. */
  skipped?: string;
}

/**
 * The replays the `scan` step at `index` (from 0) may make (ADR 0035, section 4). None with
 * `"restore": "none"`. None by default when an earlier step could commit something on a replay
 * (`riskyStepBefore`): it presses a control with a commit-like name, so each replay would press it
 * again and place another order; or the check can't tell, because no name could be read, a key
 * goes to whatever has focus, or Enter lands in a form field (Amendment 1). `seen` holds
 * what the live run read from each control it pressed. A flow file that sets
 * `"restore": "replay"` explicitly gets its replays anyway. Pure.
 */
export function stepReplays(
  flow: Pick<Flow, 'restore' | 'steps'>,
  index: number,
  limit: number,
  seen?: ReadonlyMap<number, FlowControlSeen>,
): StepReplays {
  if (flow.restore === 'none') return { replays: 0, skipped: 'the flow sets "restore": "none"' };
  if (flow.restore === undefined) {
    const risk = riskyStepBefore(flow, index, seen);
    const step = risk === undefined ? undefined : flow.steps[risk.index];
    if (risk !== undefined && step) {
      const why =
        risk.kind === 'commit'
          ? 'a replay would press it again'
          : 'it can’t be told whether a replay would commit something';
      return {
        replays: 0,
        skipped: `step ${risk.index + 1} (${describeFlowStep(step)}) ${risk.reason}, and ${why}; set "restore": "replay" in the flow file to replay it anyway`,
      };
    }
  }
  return { replays: Math.max(0, limit) };
}

/**
 * The time a `scan` step's replays may take, in milliseconds: `timeoutMs` per replay, each about
 * one page's work (the journey up to the step, then an engine on it). It is the step's own, apart
 * from the flow's deadline, so a slow replay can't use up the time of the steps after it. Pure.
 */
export function stepReplayBudgetMs(replays: number, timeoutMs: number): number {
  return timeoutMs * Math.max(0, replays);
}

/**
 * How much later the flow's own deadline moves after a `scan` step that took `elapsedMs`: the time
 * past the step's own `timeoutMs`, which went to replays and the engines on them, at most one
 * `timeoutMs` more than the step's replay budget (the last engine may run that long after its
 * replay). Replay work is charged to the step's replay budget, not to the flow's steps. Pure.
 */
export function flowDeadlineExtensionMs(
  elapsedMs: number,
  replays: number,
  timeoutMs: number,
): number {
  if (replays <= 0) return 0;
  const past = Math.max(0, elapsedMs - timeoutMs);
  return Math.min(past, stepReplayBudgetMs(replays, timeoutMs) + timeoutMs);
}

/** What a scan step needs from its restorer. */
export interface StepRestore {
  /** Replays this step may still make. */
  readonly left: number;
  /** Replays made so far, failed ones included. */
  readonly used: number;
  /**
   * Starts the step's replay clock (`budgetMs` from now). The scan calls it once the engines on
   * the live page are done, so their time isn't taken from the replays. The first `restore`
   * starts it when nothing has.
   */
  start(): void;
  /** One replay: a fresh page at this step, or undefined when none is left or the replay failed. */
  restore(): Promise<Page | undefined>;
  /**
   * Why findings read on `page` can't be kept (it left the allowed origins or the step's address),
   * or undefined.
   */
  pageProblem(page: Page): string | undefined;
  /**
   * Closes the browser context of a page this restorer returned, once whoever used it is done, so
   * a step with many replays doesn't keep them all open. `close()` closes the rest.
   */
  release(page: Page): Promise<void>;
  /**
   * What the replay guard stopped on this step's replays so far (requests, navigations, new pages,
   * WebSocket messages; `guardReplayPage`). The scan compares it before and after each
   * engine, and records the engine as not finished when it grew.
   */
  readonly blocked: number;
  /**
   * One replay of the journey for the text spacing check (Amendment 6): `input.steps` steps from
   * the start (never past this `scan` step), optionally with a style sheet in every document. It
   * counts toward the same limit and budget as `restore()`. Undefined when none is left or the
   * replay couldn't be used (it couldn't open, start or be guarded, it ran out of time, was stopped
   * or left the allowed origins).
   */
  journey?(input: JourneyReplayInput): Promise<JourneyReplay | undefined>;
  /**
   * Runs one page read of the text spacing check (Amendment 6) within the step's replay budget:
   * `work` gets the milliseconds left (`Infinity` with no budget) and its result is dropped once
   * they run out. It is tracked like a replay, so `close()` waits for it (briefly) and ends it by
   * closing the contexts. Undefined when the restorer is closed, the time is up or the read fails.
   */
  journeyRead?<T>(work: (leftMs: number) => Promise<T | undefined>): Promise<T | undefined>;
}

/** What the text spacing check asks a journey replay for (ADR 0035, Amendment 6). */
export interface JourneyReplayInput {
  /** How many of the flow's steps to run from its start; at most the `scan` step's number. */
  steps: number;
  /**
   * A style sheet added to every document the replay's context loads, before the journey starts
   * (an init script): the WCAG text spacing. Absent for the control replay.
   */
  style?: string;
  /**
   * Called right before each step runs (`ReplayFlowOptions.beforeStep`), with the replay's page.
   * It must only read the page. Errors stop the replay like a failed step.
   */
  beforeStep?: (page: Page, step: FlowStep, index: number) => Promise<void>;
  /**
   * The elements the live run's clicks landed on (`ReplayFlowOptions.clickLeaves`): each click
   * must land on that same element, or it is declined. Required: a journey replay never clicks
   * as a live run does. With no leaves, pass an empty map; every click then declines (`leaf`).
   */
  clickLeaves: ReadonlyMap<number, ClickLeaf | null>;
}

/**
 * A journey replay that ran: it completed its steps, or stopped at `step` (from 0) because the step
 * failed. The page is on an allowed origin and has the request guard on. The raw failure reason is
 * never passed on (it can quote page markup). Whoever asked closes it with `release`.
 */
export type JourneyReplay =
  | { completed: true; page: Page }
  | {
      completed: false;
      step: number;
      page: Page;
      /**
       * Set when the step stopped because the click check declined to click
       * (`ReplayFlowResult.declined`), not because the step failed.
       */
      declined?: ClickDecline;
    };

/** A step's restorer, with the cleanup the flow runner calls when the step's scan ends. */
export interface StepRestorer extends StepRestore {
  /** Replays made that didn't give a usable page. */
  readonly failed: number;
  /** Why each failed replay failed (safe to show: no typed values). */
  readonly failures: readonly string[];
  /**
   * Closes every browser context its replays opened, after any replay still running ends. Later
   * `restore` calls return undefined without opening anything.
   */
  close(): Promise<void>;
}

export interface StepRestorerInput {
  session: Pick<BrowserSession, 'newPage'>;
  flow: Flow;
  /** The `scan` step's number from 0: the replay runs the steps before it. */
  index: number;
  viewport: Viewport;
  /** The address the flow itself reached at this step: a replay must reach the same one. */
  stepUrl: string;
  values: ReadonlyMap<number, string>;
  allowedOrigins: readonly string[];
  /** Replays allowed for this step (`stepReplays`). */
  limit: number;
  /**
   * The time the step's replays may take (`stepReplayBudgetMs`), from `start()`: no replay starts
   * after it runs out, and it cuts each replayed step's timeout.
   */
  budgetMs?: number;
  signal?: AbortSignal;
  log: Logger;
  /** Puts the request guard on a replayed page; `guardReplayPage` by default (tests pass a fake). */
  guard?: (page: Page, allowed: readonly string[], onBlocked: () => void) => Promise<unknown>;
  /** Prepares a replay's context before its journey; `prepareReplayContext` by default. */
  prepare?: (context: OpenedPage['context']) => Promise<unknown>;
  /** Adds a style sheet to a journey replay's context (`addReplayStyle` by default). */
  addStyle?: (context: OpenedPage['context'], css: string) => Promise<unknown>;
  /** Replays the steps; `replayFlow` by default (tests pass a fake). */
  replay?: (page: Page, flow: Flow, options: ReplayFlowOptions) => Promise<ReplayFlowResult>;
  now?: () => number;
}

const withoutHash = (url: string): string => url.split('#')[0] ?? url;

/** The longest `close()` waits for replays still running once their contexts are closed. */
const CLOSE_WAIT_MS = 2_000;

/** Waits until every promise settled, or `ms` passed, whichever comes first. */
async function settledWithin(promises: readonly Promise<unknown>[], ms: number): Promise<void> {
  if (!promises.length) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
    // Never keeps the process alive on its own.
    if (typeof timer === 'object' && 'unref' in timer) timer.unref();
  });
  try {
    await Promise.race([Promise.allSettled(promises).then(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Why a replayed page can't stand in for the flow's step, or undefined when it can: it must be on
 * an allowed origin and at the address the flow reached (ignoring the `#fragment`). Pure.
 */
export function replayedPageProblem(
  url: string,
  stepUrl: string,
  allowedOrigins: readonly string[],
): string | undefined {
  const off = flowPageOriginProblem(url, allowedOrigins);
  if (off) return off;
  if (withoutHash(url) !== withoutHash(stepUrl)) {
    return 'the replay reached another address than the flow did';
  }
  return undefined;
}

/**
 * The restorer of one `scan` step. Each `restore()` opens a fresh browser context (signed out when
 * the flow says so), replays the steps before the `scan` step with `replayFlow`, and returns the
 * page when it ended on an allowed origin at the step's address. A replay that fails is closed at
 * once and counts toward the limit, so a flaky journey isn't repeated without end.
 */
export function createStepRestorer(input: StepRestorerInput): StepRestorer {
  const replay = input.replay ?? replayFlow;
  const now = input.now ?? Date.now;
  const opened: OpenedPage[] = [];
  const running = new Set<Promise<unknown>>();
  const failures: string[] = [];
  const upToStep: Flow = { ...input.flow, steps: input.flow.steps.slice(0, input.index) };
  let used = 0;
  let failed = 0;
  let blocked = 0;
  const guard = input.guard ?? guardReplayPage;
  const prepare = input.prepare ?? prepareReplayContext;
  const addStyle = input.addStyle ?? addReplayStyle;
  let closed = false;
  let deadline: number | undefined;
  const start = (): void => {
    if (deadline === undefined && input.budgetMs !== undefined) deadline = now() + input.budgetMs;
  };

  const fail = async (page: OpenedPage | undefined, reason: string): Promise<undefined> => {
    failures.push(reason);
    failed++;
    input.log.debug(`flow "${input.flow.id}" step ${input.index + 1}: replay failed: ${reason}`);
    if (page) await page.close().catch(() => undefined);
    return undefined;
  };

  /** A fresh page for a replay, prepared for the request guard, or undefined (recorded failed). */
  async function openReplay(): Promise<OpenedPage | undefined> {
    const page = await input.session
      .newPage(input.viewport, {
        signedOut: input.flow.startSignedOut === true,
        // A service worker's requests would pass the request guard unseen.
        blockServiceWorkers: true,
      })
      .catch((err: unknown) => {
        failures.push(`the browser could not open a page: ${String(err).split('\n')[0]}`);
        failed++;
        return undefined;
      });
    if (!page) return undefined;
    opened.push(page);
    if (closed) return fail(page, 'the step had finished');
    // Before the journey: WebSocket messages can be turned off at hand-off (`guardReplayPage`).
    const prepared = await prepare(page.context).then(
      () => true,
      () => false,
    );
    if (!prepared) return fail(page, 'the replay could not be prepared for the request guard');
    return page;
  }

  async function once(): Promise<Page | undefined> {
    const page = await openReplay();
    if (!page) return undefined;
    const result = await replay(page.page, upToStep, {
      values: input.values,
      allowedOrigins: input.allowedOrigins,
      ...(input.signal ? { signal: input.signal } : {}),
      ...(deadline !== undefined ? { deadline } : {}),
      // Earlier scan steps are passed through, not scanned again.
      onScan: async () => undefined,
      now,
    });
    if (!result.ok) return fail(page, `step ${result.step + 1}: ${result.reason}`);
    const problem = replayedPageProblem(page.page.url(), input.stepUrl, input.allowedOrigins);
    if (problem) return fail(page, problem);
    if (closed) return fail(page, 'the step had finished');
    // The journey is done: from here nothing the engines do may send a request that changes
    // something or leave the page (ADR 0035, Amendment 2). Set before any engine sees the page.
    const guarded = await guard(page.page, [input.stepUrl, page.page.url()], () => {
      blocked++;
    }).then(
      () => true,
      () => false,
    );
    if (!guarded) return fail(page, 'the request guard could not be set on the replay');
    if (closed) return fail(page, 'the step had finished');
    return page.page;
  }

  /**
   * One journey replay for the text spacing check (Amendment 6): the same fresh, prepared context,
   * values, origins, deadline and signal as `once`, with the style sheet added before the journey
   * when asked. It stops at the first failed step (nothing more is pressed or typed there). Failure
   * reasons are fixed sentences: the raw error is never stored or logged.
   */
  async function journeyOnce(j: JourneyReplayInput): Promise<JourneyReplay | undefined> {
    const page = await openReplay();
    if (!page) return undefined;
    if (j.style !== undefined) {
      const styled = await addStyle(page.context, j.style).then(
        () => true,
        () => false,
      );
      if (!styled) return fail(page, 'text spacing check: the style sheet could not be added');
    }
    const steps = Math.max(0, Math.min(Math.floor(j.steps), input.index));
    const beforeStep = j.beforeStep;
    const result = await replay(
      page.page,
      { ...input.flow, steps: input.flow.steps.slice(0, steps) },
      {
        values: input.values,
        allowedOrigins: input.allowedOrigins,
        ...(input.signal ? { signal: input.signal } : {}),
        ...(deadline !== undefined ? { deadline } : {}),
        onScan: async () => undefined,
        clickLeaves: j.clickLeaves,
        ...(beforeStep
          ? {
              beforeStep: async (step, i) => {
                await beforeStep(page.page, step, i);
                // The step may have closed while the hook read the page: don't start the step.
                if (closed) throw new Error('the step had finished');
              },
            }
          : {}),
        now,
      },
    );
    if (closed) return fail(page, 'the step had finished');
    // Never read off the allowed origins, whatever the journey did.
    const off = flowPageOriginProblem(page.page.url(), input.allowedOrigins);
    if (off) return fail(page, `text spacing check: ${off}`);
    if (!result.ok) {
      // A stop that isn't a step failing (the start, the scan stopped, time up) says nothing.
      const timeUp = deadline !== undefined && now() >= deadline;
      if (result.step < 0 || input.signal?.aborted === true || timeUp) {
        return fail(page, 'text spacing check: the replay did not start or ran out of time');
      }
    }
    // The journey ended (or stopped at a failed step): the guard goes on before anything reads it.
    const guarded = await guard(page.page, [page.page.url()], () => {
      blocked++;
    }).then(
      () => true,
      () => false,
    );
    if (!guarded) return fail(page, 'the request guard could not be set on the replay');
    if (closed) return fail(page, 'the step had finished');
    if (result.ok) return { completed: true, page: page.page };
    failed++;
    if (result.declined) {
      // Fixed words only (`CLICK_CHECK_REASONS`): no page text.
      failures.push(
        `text spacing check: step ${result.step + 1} not checked: the click check declined to click (${CLICK_CHECK_REASONS[result.declined]})`,
      );
      return { completed: false, step: result.step, page: page.page, declined: result.declined };
    }
    failures.push(`text spacing check: a replay stopped at step ${result.step + 1}`);
    return { completed: false, step: result.step, page: page.page };
  }

  /** A page read of the text spacing check, cut to the time left and tracked in `running`. */
  async function journeyRead<T>(
    work: (leftMs: number) => Promise<T | undefined>,
  ): Promise<T | undefined> {
    if (closed || input.signal?.aborted) return undefined;
    const left = deadline === undefined ? Number.POSITIVE_INFINITY : deadline - now();
    if (left <= 0) return undefined;
    const started = Promise.resolve().then(() => work(left));
    const pending = (
      Number.isFinite(left)
        ? withTimeout(started, left, 'text spacing check: a page read')
        : started
    ).catch(() => undefined);
    running.add(pending);
    try {
      const value = await pending;
      return closed ? undefined : value;
    } finally {
      running.delete(pending);
    }
  }

  /** Counts one replay toward the limit and runs `work` unless none is left. */
  async function counted<T>(work: () => Promise<T | undefined>): Promise<T | undefined> {
    if (closed || used >= input.limit || input.signal?.aborted) return undefined;
    start();
    if (deadline !== undefined && now() >= deadline) {
      failures.push('the flow ran out of time (timeoutMs)');
      return undefined;
    }
    used++;
    const pending = work();
    running.add(pending);
    try {
      return await pending;
    } finally {
      running.delete(pending);
    }
  }

  return {
    get left() {
      return closed ? 0 : Math.max(0, input.limit - used);
    },
    get used() {
      return used;
    },
    get failed() {
      return failed;
    },
    get blocked() {
      return blocked;
    },
    failures,
    start,
    restore: () => counted(once),
    journey: (j) => counted(() => journeyOnce(j)),
    journeyRead,
    pageProblem(page) {
      return replayedPageProblem(page.url(), input.stepUrl, input.allowedOrigins);
    },
    async release(page) {
      const i = opened.findIndex((p) => p.page === page);
      const found = opened[i];
      if (!found) return;
      opened.splice(i, 1);
      await found.close().catch(() => undefined);
    },
    async close() {
      closed = true;
      // Contexts first: a replay still running in one then fails at its next step, so the step
      // never waits on a journey that is stuck (a hung page, a fake that never answers).
      await Promise.allSettled(opened.map((p) => p.close()));
      await settledWithin([...running], CLOSE_WAIT_MS);
      // Anything opened while that ran (a replay between `newPage` and its `closed` check).
      await Promise.allSettled(opened.map((p) => p.close()));
    },
  };
}
