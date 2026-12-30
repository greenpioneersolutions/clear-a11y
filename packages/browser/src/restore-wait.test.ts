import type { Page } from 'playwright';
import {
  deadlineIn,
  isOwnPageState,
  pastDeadline,
  restoreWaitMs,
  timedRestore,
  timeLeftMs,
} from './restore-wait.js';
import { createPageContext } from './session.js';
import type { PageContext } from './types.js';

const page = { url: () => 'http://localhost/a', on: () => undefined } as unknown as Page;
const config = { timeoutMs: 5_000 } as PageContext['config'];

describe('restore wait (ADR 0035, Amendment 2)', () => {
  it('adds up the time each restore call takes, failed ones included', async () => {
    let clock = 1_000;
    const restore = timedRestore(
      async () => {
        clock += 4_000;
        return page;
      },
      () => clock,
    );
    expect(restoreWaitMs({ restore })).toBe(0);
    await restore();
    await restore();
    expect(restoreWaitMs({ restore })).toBe(8_000);
    const failing = timedRestore(
      async () => {
        clock += 500;
        throw new Error('replay failed');
      },
      () => clock,
    );
    await expect(failing()).rejects.toThrow('replay failed');
    expect(restoreWaitMs({ restore: failing })).toBe(500);
  });

  it('wraps once, and reads 0 without a restore', () => {
    const restore = timedRestore(async () => undefined);
    expect(timedRestore(restore)).toBe(restore);
    expect(restoreWaitMs({})).toBe(0);
    expect(restoreWaitMs({ restore: async () => undefined })).toBe(0);
  });

  it('leaves the wait out of an engine’s deadline', async () => {
    let clock = 0;
    const restore = timedRestore(
      async () => {
        clock += 10_000;
        return page;
      },
      () => clock,
    );
    const deadline = 5_000;
    clock = 4_000;
    await restore();
    // 14 s have passed, 10 s of them waiting for the replay: 4 s of the engine's own.
    expect(pastDeadline({ restore }, deadline, clock)).toBe(false);
    expect(timeLeftMs({ restore }, deadline, clock)).toBe(1_000);
    expect(pastDeadline({ restore }, deadline, clock + 1_001)).toBe(true);
    expect(pastDeadline({}, deadline, 5_001)).toBe(true);
  });

  it('starts a deadline from the wait so far, so only later waits are left out', async () => {
    let clock = 0;
    const restore = timedRestore(
      async () => {
        clock += 10_000;
        return page;
      },
      () => clock,
    );
    await restore();
    // 10 s waited before the deadline was set: they don't make the new budget longer.
    const deadline = deadlineIn({ restore }, 2_000, clock);
    expect(pastDeadline({ restore }, deadline, clock + 2_001)).toBe(true);
    await restore();
    expect(pastDeadline({ restore }, deadline, clock + 1_000)).toBe(false);
  });

  it('times the restore a page context is created with', async () => {
    const ctx = createPageContext({
      page,
      url: 'http://localhost/a',
      viewport: { name: 'desktop', width: 1280, height: 800 },
      config,
      flowStep: true,
      restore: async () => page,
    });
    expect(ctx.restore).toBeDefined();
    await ctx.restore?.();
    expect(restoreWaitMs(ctx)).toBeGreaterThanOrEqual(0);
  });
});

describe('isOwnPageState', () => {
  it('is the page as loaded and a flow step, never an opened state', () => {
    expect(isOwnPageState({ state: 'default' })).toBe(true);
    expect(isOwnPageState({ state: 'default', stateMeta: { kind: 'default' } })).toBe(true);
    expect(isOwnPageState({ state: 'shop/basket', stateMeta: { kind: 'flow' } })).toBe(true);
    expect(isOwnPageState({ state: 'dialog:open#terms', stateMeta: { kind: 'dialog' } })).toBe(
      false,
    );
    expect(
      isOwnPageState({ state: 'shop/basket>dialog:open#terms', stateMeta: { kind: 'dialog' } }),
    ).toBe(false);
    expect(isOwnPageState({ state: 'shop/basket' })).toBe(false);
  });
});
