import type { Page } from 'playwright';
import type { PageContext } from './types.js';

/**
 * Time spent waiting for `ctx.restore` (ADR 0035, Amendment 2). On a recorded flow's step a fresh
 * copy of the page is a replay of the journey, which can take as long as a sign-in and a few pages.
 * That wait counts toward the step's replay budget, not toward the engine's own time budget, so an
 * engine checks its deadline with `pastDeadline(ctx, deadline)` and the runner extends an engine's
 * time limit by `restoreWaitMs(ctx)`.
 */

type Restore = NonNullable<PageContext['restore']>;

/** Milliseconds waited, by the (wrapped) restore function the page context carries. */
const waits = new WeakMap<Restore, { ms: number }>();

/**
 * Wraps a `restore` function so the time each call takes is added up (`restoreWaitMs`).
 * `createPageContext` wraps the `restore` it is given; wrapping a wrapped function returns it as is.
 */
export function timedRestore(restore: Restore, now: () => number = Date.now): Restore {
  if (waits.has(restore)) return restore;
  const total = { ms: 0 };
  const timed: Restore = async (): Promise<Page | undefined> => {
    const start = now();
    try {
      return await restore();
    } finally {
      total.ms += Math.max(0, now() - start);
    }
  };
  waits.set(timed, total);
  return timed;
}

/** Milliseconds this page context has spent waiting for `ctx.restore` so far (0 without one). */
export function restoreWaitMs(ctx: Pick<PageContext, 'restore'>): number {
  return ctx.restore ? (waits.get(ctx.restore)?.ms ?? 0) : 0;
}

/**
 * True once `deadline` (a `Date.now()` time) has passed, not counting the time spent waiting for
 * `ctx.restore`: an engine's own budget doesn't pay for replays of a flow step. Pure apart from
 * the clock.
 */
export function pastDeadline(
  ctx: Pick<PageContext, 'restore'>,
  deadline: number,
  now: number = Date.now(),
): boolean {
  return now - restoreWaitMs(ctx) > deadline;
}

/**
 * A deadline `budgetMs` from now for `pastDeadline` and `timeLeftMs`: only the time the engine
 * spends from now on, without waiting for `ctx.restore`, counts toward it. Pure apart from the clock.
 */
export function deadlineIn(
  ctx: Pick<PageContext, 'restore'>,
  budgetMs: number,
  now: number = Date.now(),
): number {
  return now + budgetMs - restoreWaitMs(ctx);
}

/** Milliseconds left until `deadline`, not counting the wait for `ctx.restore`. Pure apart from the clock. */
export function timeLeftMs(
  ctx: Pick<PageContext, 'restore'>,
  deadline: number,
  now: number = Date.now(),
): number {
  return deadline + restoreWaitMs(ctx) - now;
}

/**
 * True when the page context is the page's own state: the page as loaded (`default`), or a
 * recorded flow's step (`stateMeta.kind === 'flow'`, ADR 0035), which is the page as the journey
 * left it. Checks that run only in a page's own state (they reset the page and start from a clean
 * load) use it, so they also run at flow steps, where every reset is a replay (`reloadPageView`).
 */
export function isOwnPageState(ctx: Pick<PageContext, 'state' | 'stateMeta'>): boolean {
  if (ctx.stateMeta?.kind === 'flow') return true;
  return ctx.state === 'default' && (!ctx.stateMeta || ctx.stateMeta.kind === 'default');
}
