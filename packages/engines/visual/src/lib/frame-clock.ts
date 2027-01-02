/**
 * A page clock the flash check (SC 2.3.1) steps one frame at a time, so the page is recorded at a
 * steady 30 frames a second of page time however slow the screenshots are.
 *
 * Installed with `page.addInitScript` on the flash check's own page, before the page's scripts
 * run, so every timer goes through it. Until `hold()` the page runs on real time (each call goes to
 * the browser's own function). After it, `setTimeout`, `setInterval` and `requestAnimationFrame`
 * callbacks run only inside `advance(ms)`, in order, as if that much time had passed, with
 * `Date` and `performance.now()` moved forward to match (animation frames every 1/60 s).
 *
 * Playwright's `page.clock` is not used: it is installed for the whole browser context and would
 * also fake time on the page the other visual checks and the motion check work on.
 *
 * Limits: timers in workers, `requestVideoFrameCallback`, and timers a script saved a reference
 * to before the page's first script ran keep real time. The flash check finds what keeps changing
 * on real time with a still probe and never reports it as a violation.
 */
export interface FrameClock {
  /** Stops real time for the page's timers and animation frames. */
  hold(): void;
  /** Moves page time forward by `ms`, running what falls due. Returns how many callbacks ran. */
  advance(ms: number): Promise<number>;
  /** Timers and animation frames waiting to run. */
  pending(): number;
  /** Waits `ms` of real time (the page's own `setTimeout` is held). */
  sleep(ms: number): Promise<void>;
}

declare global {
  interface Window {
    __ca11yFrameClock?: FrameClock;
  }
}

/** The parts of `window` the clock replaces (a stand-in in unit tests). */
export interface FrameClockHost {
  setTimeout: (cb: never, ms?: number, ...args: unknown[]) => unknown;
  clearTimeout: (id?: never) => void;
  setInterval: (cb: never, ms?: number, ...args: unknown[]) => unknown;
  clearInterval: (id?: never) => void;
  requestAnimationFrame: (cb: FrameRequestCallback) => number;
  cancelAnimationFrame: (id: number) => void;
  Date: DateConstructor;
  performance: { now: () => number };
  __ca11yFrameClock?: FrameClock;
}

/**
 * Installs `__ca11yFrameClock` on `host` (the page's `window` when run through `addInitScript`,
 * which passes no argument). Self-contained: it runs inside the page. Idempotent.
 */
export function installFrameClock(host?: FrameClockHost): void {
  // The host's timer functions are swapped in place, so it is handled as a loose record here.
  type Cb = (...args: unknown[]) => void;
  type Fn = (...args: unknown[]) => unknown;
  const h = host ?? (window as unknown as FrameClockHost);
  const w = h as unknown as Record<string, unknown>;
  if (h.__ca11yFrameClock) return;
  const bind = (name: string): Fn => (w[name] as Fn).bind(h);
  const realSetTimeout = bind('setTimeout') as (cb: Cb, ms: number) => unknown;
  const realClearTimeout = bind('clearTimeout') as (id: unknown) => void;
  const realSetInterval = bind('setInterval') as (cb: Cb, ms: number) => unknown;
  const realClearInterval = bind('clearInterval') as (id: unknown) => void;
  const realRaf = bind('requestAnimationFrame') as (cb: FrameRequestCallback) => number;
  const realCaf = bind('cancelAnimationFrame') as (id: number) => void;
  const RealDate = h.Date;
  const perf = h.performance;
  const realPerfNow = perf.now.bind(perf);
  const FRAME = 1000 / 60;
  const MAX_CALLBACKS = 2_000;

  let held = false;
  let dateBase = 0;
  let perfBase = 0;
  let offset = 0;
  const perfNow = (): number => (held ? perfBase + offset : realPerfNow());
  const dateNow = (): number => (held ? dateBase + offset : RealDate.now());

  interface Timer {
    cb: Cb;
    args: unknown[];
    /** Due time on the `performance.now()` scale. */
    due: number;
    interval: number | null;
    /** The browser timer standing for it while page time is real. */
    real: unknown;
  }
  const timers = new Map<number, Timer>();
  const frames = new Map<number, { cb: FrameRequestCallback; real: number | null }>();
  let nextId = 1;

  const schedule = (id: number, t: Timer): void => {
    if (held) return;
    const delay = Math.max(0, t.due - realPerfNow());
    t.real =
      t.interval === null
        ? realSetTimeout(() => {
            timers.delete(id);
            t.cb(...t.args);
          }, delay)
        : realSetInterval(() => {
            t.due = realPerfNow() + (t.interval ?? 0);
            t.cb(...t.args);
          }, t.interval);
  };
  const add = (cb: unknown, ms: unknown, args: unknown[], repeat: boolean): unknown => {
    // String callbacks are rare: they stay on the browser's own timers.
    if (typeof cb !== 'function') {
      const fn = (repeat ? realSetInterval : realSetTimeout) as unknown as Fn;
      return fn(cb, ms, ...args);
    }
    const delay = Math.max(0, Number(ms) || 0);
    const id = nextId++;
    const t: Timer = {
      cb: cb as Cb,
      args,
      due: perfNow() + delay,
      interval: repeat ? Math.max(1, delay) : null,
      real: null,
    };
    timers.set(id, t);
    schedule(id, t);
    return id;
  };
  const clear = (id: unknown): void => {
    const t = typeof id === 'number' ? timers.get(id) : undefined;
    if (!t) {
      realClearTimeout(id);
      return;
    }
    if (t.real !== null) {
      if (t.interval === null) realClearTimeout(t.real);
      else realClearInterval(t.real);
    }
    timers.delete(id as number);
  };

  w.setTimeout = ((cb: unknown, ms?: unknown, ...args: unknown[]) =>
    add(cb, ms, args, false)) as unknown;
  w.setInterval = ((cb: unknown, ms?: unknown, ...args: unknown[]) =>
    add(cb, ms, args, true)) as unknown;
  w.clearTimeout = clear as unknown;
  w.clearInterval = clear as unknown;
  w.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    const id = nextId++;
    const entry = { cb, real: null as number | null };
    frames.set(id, entry);
    if (!held)
      entry.real = realRaf((ts) => {
        frames.delete(id);
        cb(ts);
      });
    return id;
  }) as unknown;
  w.cancelAnimationFrame = ((id: number) => {
    const entry = frames.get(id);
    if (!entry) return realCaf(id);
    if (entry.real !== null) realCaf(entry.real);
    frames.delete(id);
  }) as unknown;

  // `Date` with page time: `new Date()` and `Date.now()`; every other use is the real one.
  const FakeDate = function (this: unknown, ...args: unknown[]) {
    if (!new.target) return new RealDate(dateNow()).toString();
    return args.length
      ? new (RealDate as unknown as new (...a: unknown[]) => Date)(...args)
      : new RealDate(dateNow());
  };
  const fake = FakeDate as unknown as Record<string, unknown>;
  fake.prototype = RealDate.prototype;
  fake.now = dateNow;
  fake.parse = RealDate.parse;
  fake.UTC = RealDate.UTC;
  w.Date = FakeDate;
  Object.defineProperty(perf, 'now', { value: perfNow, configurable: true, writable: true });

  const clock: FrameClock = {
    hold() {
      if (held) return;
      dateBase = RealDate.now();
      perfBase = realPerfNow();
      offset = 0;
      held = true;
      for (const t of timers.values()) {
        if (t.real !== null) {
          if (t.interval === null) realClearTimeout(t.real);
          else realClearInterval(t.real);
          t.real = null;
        }
        t.due = Math.max(perfBase, t.due);
      }
      for (const f of frames.values()) {
        if (f.real !== null) realCaf(f.real);
        f.real = null;
      }
    },
    async advance(ms: number) {
      if (!held) return 0;
      const end = offset + Math.max(0, ms);
      let ran = 0;
      let nextFrame = Math.floor(offset / FRAME + 1e-9) * FRAME + FRAME;
      while (ran < MAX_CALLBACKS) {
        let timerId = -1;
        let timerAt = Infinity;
        for (const [id, t] of timers) {
          const at = t.due - perfBase;
          if (at < timerAt) {
            timerAt = at;
            timerId = id;
          }
        }
        const frameAt = frames.size ? nextFrame : Infinity;
        const at = Math.min(timerAt, frameAt);
        if (at > end + 1e-9) break;
        offset = Math.max(offset, at);
        if (frameAt <= timerAt) {
          const batch = [...frames.values()];
          frames.clear();
          const ts = perfNow();
          for (const f of batch) {
            try {
              f.cb(ts);
            } catch (err) {
              realSetTimeout(() => {
                throw err;
              }, 0);
            }
            ran++;
          }
          nextFrame += FRAME;
        } else {
          const t = timers.get(timerId) as Timer;
          if (t.interval === null) timers.delete(timerId);
          else t.due += t.interval;
          try {
            t.cb(...t.args);
          } catch (err) {
            realSetTimeout(() => {
              throw err;
            }, 0);
          }
          ran++;
        }
        // Let promise callbacks the last one queued run before the next one.
        await Promise.resolve();
        if (!frames.size) nextFrame = Math.floor(offset / FRAME + 1e-9) * FRAME + FRAME;
      }
      offset = end;
      return ran;
    },
    pending: () => timers.size + frames.size,
    sleep: (ms: number) => new Promise<void>((resolve) => realSetTimeout(() => resolve(), ms)),
  };
  Object.defineProperty(w, '__ca11yFrameClock', { value: clock, configurable: true });
}
