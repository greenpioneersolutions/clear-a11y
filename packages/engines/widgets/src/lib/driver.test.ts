import type { Page, PageContext } from '@clear-a11y/browser';
import { activates, CommitLikeControl, Driver, NoFreshPage } from './driver.js';

/** A page whose focused control has `name`, recording the keys pressed and controls clicked. */
function fakeCtx(
  name: string | Error,
  flowStep: boolean,
  restore?: () => Promise<Page | undefined>,
) {
  const pressed: string[] = [];
  const clicked: string[] = [];
  const read = async () => {
    if (name instanceof Error) throw name;
    return name;
  };
  const page = {
    url: () => 'https://shop.test/basket',
    evaluate: async (fn: unknown) => (fn === undefined ? undefined : read()),
    waitForTimeout: async () => undefined,
    keyboard: {
      press: async (key: string) => {
        pressed.push(key);
      },
    },
    locator: (selector: string) => ({
      first: () => ({
        evaluate: async () => read(),
        click: async () => {
          clicked.push(selector);
        },
      }),
    }),
  } as unknown as Page;
  const ctx = {
    page,
    url: 'https://shop.test/basket',
    state: 'shop/basket',
    stateMeta: { kind: 'flow' },
    config: { timeoutMs: 5_000 },
    ...(flowStep ? { flowStep: true } : {}),
    ...(restore ? { restore } : {}),
  } as unknown as PageContext;
  return { ctx, pressed, clicked };
}

describe('activates', () => {
  it('is Enter and Space only', () => {
    for (const key of ['Enter', ' ', 'Space', 'NumpadEnter'])
      expect(activates(key), key).toBe(true);
    for (const key of ['Tab', 'ArrowDown', 'Escape', 'Home', 'a']) {
      expect(activates(key), key).toBe(false);
    }
  });
});

describe('Driver on a recorded flow step (ADR 0035, Amendments 1 and 2)', () => {
  it('never presses Enter or Space on a commit-like control, and stops the script', async () => {
    const { ctx, pressed } = fakeCtx('Delete', true);
    const drv = new Driver(ctx, 0);
    await expect(drv.press('Enter')).rejects.toBeInstanceOf(CommitLikeControl);
    expect(pressed).toEqual([]);
    expect(drv.stoppedBy()).toBeInstanceOf(CommitLikeControl);
    expect(drv.refused).toBe(1);
    // Sticky: a script that caught the error can't go on.
    await expect(drv.press('ArrowDown')).rejects.toBeInstanceOf(CommitLikeControl);
    expect(pressed).toEqual([]);
    drv.clearStop();
    await drv.press('ArrowDown').catch(() => undefined);
    expect(pressed).toEqual(['ArrowDown']);
  });

  it('never clicks a commit-like control', async () => {
    const { ctx, clicked } = fakeCtx('Place order', true);
    const drv = new Driver(ctx, 0);
    await expect(drv.click('#order')).rejects.toBeInstanceOf(CommitLikeControl);
    expect(clicked).toEqual([]);
  });

  it('presses arrow keys, and Enter on ordinary names', async () => {
    const { ctx, pressed } = fakeCtx('Show more', true);
    const drv = new Driver(ctx, 0);
    await drv.press('ArrowDown').catch(() => undefined);
    await drv.press('Enter').catch(() => undefined);
    expect(pressed).toEqual(['ArrowDown', 'Enter']);
    expect(drv.stoppedBy()).toBeUndefined();
  });

  it('does not press Enter when the focused name can’t be read', async () => {
    const { ctx, pressed } = fakeCtx(new Error('detached'), true);
    const drv = new Driver(ctx, 0);
    await expect(drv.press('Enter')).rejects.toBeInstanceOf(CommitLikeControl);
    expect(pressed).toEqual([]);
  });

  it('neither presses Enter on nor clicks a control whose name is empty', async () => {
    for (const empty of ['', '   ']) {
      const { ctx, pressed, clicked } = fakeCtx(empty, true);
      const drv = new Driver(ctx, 0);
      await expect(drv.press('Enter')).rejects.toBeInstanceOf(CommitLikeControl);
      drv.clearStop();
      await expect(drv.click('#icon')).rejects.toBeInstanceOf(CommitLikeControl);
      expect(pressed).toEqual([]);
      expect(clicked).toEqual([]);
    }
  });

  it('presses anything off flow pages, where the destructive-name rules apply instead', async () => {
    const { ctx, pressed } = fakeCtx('Delete', false);
    const drv = new Driver(ctx, 0);
    await drv.press('Enter').catch(() => undefined);
    expect(pressed).toEqual(['Enter']);
  });

  it('stops with NoFreshPage when the step has no replay left', async () => {
    const { ctx, pressed } = fakeCtx('Show more', true, async () => undefined);
    const drv = new Driver(ctx, 0);
    await drv.press('ArrowDown').catch(() => undefined);
    await expect(drv.fresh()).rejects.toBeInstanceOf(NoFreshPage);
    expect(drv.stoppedBy()).toBeInstanceOf(NoFreshPage);
    expect(drv.refused).toBe(0);
    expect(pressed).toEqual(['ArrowDown']);
  });
});
