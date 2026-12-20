import { installHoverClock, type ClockHost, type HoverClock } from './hover-clock.js';

/** A stand-in for `window` with Node's timers and a Date and performance of its own. */
function fakeHost(): ClockHost & { __ca11yHoverClock?: HoverClock } {
  return {
    setTimeout: (cb: unknown, ms?: number, ...args: unknown[]) =>
      setTimeout(cb as (...a: unknown[]) => void, ms, ...args),
    clearTimeout: (id?: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>),
    setInterval: (cb: unknown, ms?: number, ...args: unknown[]) =>
      setInterval(cb as (...a: unknown[]) => void, ms, ...args),
    clearInterval: (id?: unknown) => clearInterval(id as ReturnType<typeof setTimeout>),
    Date: { now: () => 1_000_000 },
    performance: { now: () => 500 },
  };
}

function setup() {
  const host = fakeHost();
  installHoverClock(host);
  const clock = host.__ca11yHoverClock as HoverClock;
  return { host, clock };
}

describe('installHoverClock', () => {
  it('passes timers straight through while it is not held', async () => {
    const { host } = setup();
    let ran = false;
    host.setTimeout(() => {
      ran = true;
    }, 0);
    await new Promise((r) => setTimeout(r, 10));
    expect(ran).toBe(true);
  });

  it('runs a tooltip timer of 3 seconds when 10 seconds are moved forward, without waiting', async () => {
    const { host, clock } = setup();
    clock.hold();
    let hidden = false;
    host.setTimeout(() => {
      hidden = true;
    }, 3_000);
    expect(await clock.advance(2_999)).toBe(0);
    expect(hidden).toBe(false);
    expect(await clock.advance(10_000)).toBe(1);
    expect(hidden).toBe(true);
    clock.release();
  });

  it('runs timers that other timers schedule within the same advance, in order', async () => {
    const { host, clock } = setup();
    clock.hold();
    const order: string[] = [];
    // A show delay of 200ms whose callback starts a 3s hide timer.
    host.setTimeout(() => {
      order.push('show');
      host.setTimeout(() => order.push('hide'), 3_000);
    }, 200);
    host.setTimeout(() => order.push('other'), 1_000);
    await clock.advance(10_000);
    expect(order).toEqual(['show', 'other', 'hide']);
    clock.release();
  });

  it('respects clearTimeout on a held timer (a pointer that left cancels the hide)', async () => {
    const { host, clock } = setup();
    clock.hold();
    let hidden = false;
    const id = host.setTimeout(() => {
      hidden = true;
    }, 500);
    host.clearTimeout(id);
    expect(await clock.advance(1_000)).toBe(0);
    expect(hidden).toBe(false);
    clock.release();
  });

  it('fires a repeating timer once per period and stops at the fire cap', async () => {
    const { host, clock } = setup();
    clock.hold();
    let n = 0;
    const id = host.setInterval(() => n++, 1_000);
    await clock.advance(3_500);
    expect(n).toBe(3);
    host.clearInterval(id);
    // A 0ms interval counts as one every 50ms; 10s would be 200 runs.
    host.setInterval(() => n++, 0);
    n = 0;
    await clock.advance(100_000);
    expect(n).toBe(300);
    clock.release();
  });

  it('moves Date.now and performance.now forward with the clock', async () => {
    const { host, clock } = setup();
    clock.hold();
    await clock.advance(10_000);
    expect(host.Date.now()).toBe(1_010_000);
    expect(host.performance?.now()).toBe(10_500);
    expect(clock.offset()).toBe(10_000);
    clock.release();
  });

  it('hands pending timers back to the real clock on release, and they can still be cleared', async () => {
    const { host, clock } = setup();
    clock.hold();
    let ran = 0;
    host.setTimeout(() => ran++, 5);
    const cancelled = host.setTimeout(() => ran++, 5);
    clock.release();
    host.clearTimeout(cancelled);
    await new Promise((r) => setTimeout(r, 30));
    expect(ran).toBe(1);
  });

  it('keeps going when a callback throws', async () => {
    const { host, clock } = setup();
    clock.hold();
    let after = false;
    host.setTimeout(() => {
      throw new Error('page bug');
    }, 10);
    host.setTimeout(() => {
      after = true;
    }, 20);
    expect(await clock.advance(100)).toBe(2);
    expect(after).toBe(true);
    clock.release();
  });

  it('installs once', () => {
    const host = fakeHost();
    installHoverClock(host);
    const first = host.__ca11yHoverClock;
    installHoverClock(host);
    expect(host.__ca11yHoverClock).toBe(first);
  });
});
