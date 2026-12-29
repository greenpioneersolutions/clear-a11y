import type { BrowserSession, Engine, Logger, OpenedPage, Page } from '@clear-a11y/browser';
import {
  describeFlowStep,
  familyOfEngine,
  riskyStepBefore,
  type Flow,
  type FlowControlSeen,
  type Viewport,
} from '@clear-a11y/core';
import {
  flowPageOriginProblem,
  replayFlow,
  type ReplayFlowOptions,
  type ReplayFlowResult,
} from '@clear-a11y/crawler';

/**
 * Rebuilding a recorded flow's `scan` step for the engines that change the page (ADR 0035,
 * section 4). Loading a flow step's address again usually doesn't bring the step back, so the
 * runner replays the flow from its start up to the step, in a fresh browser context, at most
 * `FLOW_LIMITS.maxReplaysPerScan` times per step. Every replay keeps the guards of the flow itself:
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

/** Which engines run at a flow step, and where. */
export interface FlowStepPlan<E extends PlannedEngine> {
  /** Read-only engines, on the live flow page. */
  live: E[];
  /** Engines that change the page, each on its own fresh replay of the step, in this order. */
  replayed: E[];
  /** Engines that don't run at the step (reported in `enginesNotRun` and `incompletePages`). */
  notRun: E[];
}

/**
 * Decides which engines run at a flow step. Read-only engines run on the live page. Engines that
 * change the page and declare `runsOnFlowSteps` get one replay each, in engine order, while
 * `replays` lasts; the replays left after them are what those engines' own `ctx.restore` calls may
 * use. Engines that send page content to a model never run there, nor do engines that change the
 * page without `runsOnFlowSteps`. With `replays` 0 (`"restore": "none"`), no engine that changes
 * the page runs. Pure.
 */
export function planFlowStep<E extends PlannedEngine>(
  engines: readonly E[],
  replays: number,
): FlowStepPlan<E> {
  const plan: FlowStepPlan<E> = { live: [], replayed: [], notRun: [] };
  for (const engine of engines) {
    if (sendsPageContent(engine.name)) plan.notRun.push(engine);
    else if (engine.mutatesPage === false) plan.live.push(engine);
    else if (engine.runsOnFlowSteps === true && plan.replayed.length < replays)
      plan.replayed.push(engine);
    else plan.notRun.push(engine);
  }
  return plan;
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
 * goes to whatever has focus, or Enter lands in a form field (Amendment 1, Proposed). `seen` holds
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

/**
 * Whether an engine's own `ctx.restore` call may replay now: only replays not kept for the engines
 * still waiting for their first page are given out. Pure.
 */
export function mayRestore(left: number, keptForLater: number): boolean {
  return left > keptForLater;
}

/** What a scan step needs from its restorer. */
export interface StepRestore {
  /** Replays this step may still make. */
  readonly left: number;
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
}

/** A step's restorer, with the cleanup the flow runner calls when the step's scan ends. */
export interface StepRestorer extends StepRestore {
  /** Replays made so far, failed ones included. */
  readonly used: number;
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
  /** Replays the steps; `replayFlow` by default (tests pass a fake). */
  replay?: (page: Page, flow: Flow, options: ReplayFlowOptions) => Promise<ReplayFlowResult>;
  now?: () => number;
}

const withoutHash = (url: string): string => url.split('#')[0] ?? url;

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
  let closed = false;
  let deadline: number | undefined;
  const start = (): void => {
    if (deadline === undefined && input.budgetMs !== undefined) deadline = now() + input.budgetMs;
  };

  const fail = async (page: OpenedPage | undefined, reason: string): Promise<undefined> => {
    failures.push(reason);
    input.log.debug(`flow "${input.flow.id}" step ${input.index + 1}: replay failed: ${reason}`);
    if (page) await page.close().catch(() => undefined);
    return undefined;
  };

  async function once(): Promise<Page | undefined> {
    const page = await input.session
      .newPage(input.viewport, { signedOut: input.flow.startSignedOut === true })
      .catch((err: unknown) => {
        failures.push(`the browser could not open a page: ${String(err).split('\n')[0]}`);
        return undefined;
      });
    if (!page) return undefined;
    opened.push(page);
    if (closed) return fail(page, 'the step had finished');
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
    return page.page;
  }

  return {
    get left() {
      return closed ? 0 : Math.max(0, input.limit - used);
    },
    get used() {
      return used;
    },
    failures,
    start,
    async restore() {
      if (closed || used >= input.limit || input.signal?.aborted) return undefined;
      start();
      if (deadline !== undefined && now() >= deadline) {
        failures.push('the flow ran out of time (timeoutMs)');
        return undefined;
      }
      used++;
      const pending = once();
      running.add(pending);
      try {
        return await pending;
      } finally {
        running.delete(pending);
      }
    },
    pageProblem(page) {
      return replayedPageProblem(page.url(), input.stepUrl, input.allowedOrigins);
    },
    async close() {
      closed = true;
      await Promise.allSettled([...running]);
      await Promise.allSettled(opened.map((p) => p.close()));
    },
  };
}
