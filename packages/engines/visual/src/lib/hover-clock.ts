import type { Page } from '@clear-a11y/browser';

/**
 * A controlled clock for the SC 1.4.13 checks (#211 item 3), scoped to the page the visual engine
 * works on.
 *
 * While the clock is held, the page's `setTimeout` and `setInterval` callbacks don't run on their
 * own: `advance(ms)` runs the ones that fall due within `ms`, in order, as if that much time had
 * passed, and moves `Date.now()` and `performance.now()` forward by the same amount. A tooltip
 * that hides itself after 3 or 5 seconds is then caught in milliseconds, without waiting.
 * `release()` hands the timers that are still pending back to the browser's own clock, with the
 * time they have left, and the page runs as before.
 *
 * Playwright's `page.clock` is not used: it is installed for the whole browser context, can't be
 * uninstalled, and would also fake the time of the motion check (SC 2.2.2), which watches the page
 * on another tab of the same context at the same time. See
 * docs/decisions/2026-12-20-hover-focus-content-controlled-clock.md.
 *
 * Limits: timers a script scheduled through a reference it saved before the clock was installed,
 * CSS animations and transitions with delays, and `requestAnimationFrame` loops all keep real time.
 */
export interface HoverClock {
  /** Starts holding new timers. Timers already scheduled keep real time. */
  hold(): void;
  /**
   * Runs the held timers that fall due within `ms` of virtual time, earliest first (a repeating
   * timer fires once per period, at most every 50ms). Returns how many callbacks ran. Stops after
   * 300 callbacks: a busy loop can't hold the scan.
   */
  advance(ms: number): Promise<number>;
  /** Hands pending held timers back to the real clock and stops holding. */
  release(): void;
  /** Total virtual time added so far, in ms. */
  offset(): number;
}

/** The parts of `window` the clock replaces. */
export interface ClockHost {
  setTimeout: (cb: unknown, ms?: number, ...args: unknown[]) => unknown;
  clearTimeout: (id?: unknown) => void;
  setInterval: (cb: unknown, ms?: number, ...args: unknown[]) => unknown;
  clearInterval: (id?: unknown) => void;
  Date: { now: () => number };
  performance?: { now: () => number };
  __ca11yHoverClock?: HoverClock;
}

declare global {
  interface Window {
    __ca11yHoverClock?: HoverClock;
  }
}

/**
 * Installs `__ca11yHoverClock` on `host` (the page's `window` when run with `page.evaluate`).
 * Self-contained: it runs inside the page. Idempotent. Outside a hold every call goes straight to
 * the browser's own functions.
 */
export function installHoverClock(host?: ClockHost): void {
  const w = (host ?? (window as unknown as ClockHost)) as ClockHost;
  if (w.__ca11yHoverClock) return;
  const real = {
    setTimeout: w.setTimeout.bind(w),
    clearTimeout: w.clearTimeout.bind(w),
    setInterval: w.setInterval.bind(w),
    clearInterval: w.clearInterval.bind(w),
    dateNow: w.Date.now.bind(w.Date),
    perfNow: w.performance ? w.performance.now.bind(w.performance) : undefined,
  };
  interface Timer {
    due: number;
    cb: (...a: unknown[]) => unknown;
    args: unknown[];
    /** Period of a repeating timer. */
    every?: number;
    /** Id of the real timer it was handed to on release. */
    real?: unknown;
  }
  const timers = new Map<number, Timer>();
  const MAX_FIRES = 300;
  const MIN_PERIOD = 50;
  let held = false;
  let now = 0;
  let added = 0;
  // Ids well above what browsers hand out, so they never collide with real ones.
  let nextId = 0x40000000;

  const schedule = (cb: unknown, ms: unknown, args: unknown[], repeat: boolean): unknown => {
    const delay = Math.max(0, Number(ms) || 0);
    if (!held || typeof cb !== 'function') {
      return repeat ? real.setInterval(cb, delay, ...args) : real.setTimeout(cb, delay, ...args);
    }
    const id = nextId++;
    timers.set(id, {
      due: now + delay,
      cb: cb as (...a: unknown[]) => unknown,
      args,
      ...(repeat ? { every: Math.max(MIN_PERIOD, delay) } : {}),
    });
    return id;
  };
  // Browsers share one id pool between timeouts and intervals: either clear works on both.
  const clear = (id: unknown): void => {
    const t = typeof id === 'number' ? timers.get(id) : undefined;
    if (!t) {
      real.clearTimeout(id);
      return;
    }
    timers.delete(id as number);
    if (t.real !== undefined) {
      if (t.every !== undefined) real.clearInterval(t.real);
      else real.clearTimeout(t.real);
    }
  };
  w.setTimeout = (cb: unknown, ms?: number, ...args: unknown[]) => schedule(cb, ms, args, false);
  w.setInterval = (cb: unknown, ms?: number, ...args: unknown[]) => schedule(cb, ms, args, true);
  w.clearTimeout = clear;
  w.clearInterval = clear;
  w.Date.now = () => real.dateNow() + added;
  if (w.performance && real.perfNow) {
    const perfNow = real.perfNow;
    w.performance.now = () => perfNow() + added;
  }

  const yieldToPage = () => new Promise<void>((resolve) => real.setTimeout(resolve, 0));

  w.__ca11yHoverClock = {
    hold() {
      held = true;
    },
    async advance(ms: number): Promise<number> {
      const end = now + Math.max(0, ms);
      let fired = 0;
      while (fired < MAX_FIRES) {
        let nextKey: number | undefined;
        let next: Timer | undefined;
        for (const [key, t] of timers) {
          if (t.real !== undefined || t.due > end) continue;
          if (!next || t.due < next.due) {
            next = t;
            nextKey = key;
          }
        }
        if (!next || nextKey === undefined) break;
        added += next.due - now;
        now = next.due;
        if (next.every !== undefined) next.due = now + next.every;
        else timers.delete(nextKey);
        fired++;
        try {
          next.cb.apply(w, next.args);
        } catch {
          // The page's own error: the clock keeps going, as the browser would.
        }
        // Lets promise chains and frameworks' own schedulers react before the next timer.
        await yieldToPage();
      }
      added += end - now;
      now = end;
      return fired;
    },
    release() {
      held = false;
      for (const [key, t] of timers) {
        if (t.real !== undefined) continue;
        const left = Math.max(0, t.due - now);
        if (t.every !== undefined) {
          const { cb, args, every } = t;
          t.real = real.setInterval(() => cb.apply(w, args), every);
        } else {
          const { cb, args } = t;
          t.real = real.setTimeout(() => {
            timers.delete(key);
            cb.apply(w, args);
          }, left);
        }
      }
    },
    offset() {
      return added;
    },
  };
}

/** Installs the clock in the page (once) and starts holding timers. */
export async function holdClock(page: Page): Promise<void> {
  // Run with no argument, so it installs on the page's own window.
  await page.evaluate(installHoverClock as () => void);
  await page.evaluate(() => window.__ca11yHoverClock?.hold());
}

/** Moves the page's held clock forward by `ms`; returns how many timers ran. */
export function advanceClock(page: Page, ms: number): Promise<number> {
  return page.evaluate((n) => window.__ca11yHoverClock?.advance(n) ?? 0, ms);
}

/** Hands held timers back to the real clock. */
export async function releaseClock(page: Page): Promise<void> {
  await page.evaluate(() => window.__ca11yHoverClock?.release());
}
