import type { Page } from 'playwright';
import { reloadPageView } from './session.js';
import type { PageContext } from './types.js';

type ReloadCtx = Parameters<typeof reloadPageView>[0];

/** A page that records the addresses it is asked to load. */
function fakePage(url: string) {
  const loaded: string[] = [];
  const page = {
    url: () => url,
    on: () => undefined,
    goto: async (to: string) => {
      loaded.push(to);
      return null;
    },
    waitForLoadState: async () => undefined,
  } as unknown as Page;
  return { page, loaded };
}

const config = { timeoutMs: 5_000 } as PageContext['config'];

describe('reloadPageView', () => {
  it('loads the address again on an ordinary page and keeps the page', async () => {
    const { page, loaded } = fakePage('http://localhost/a');
    const ctx: ReloadCtx = { page, url: 'http://localhost/a', config };
    expect(await reloadPageView(ctx)).toBe(page);
    // gotoAndSettle steps through about:blank first when the page is already at that document,
    // so the load is a real one, not a same-document no-op.
    expect(loaded).toEqual(['about:blank', 'http://localhost/a']);
  });

  it('loads another address directly', async () => {
    const { page, loaded } = fakePage('http://localhost/a');
    const ctx: ReloadCtx = { page, url: 'http://localhost/a', config };
    expect(await reloadPageView(ctx, 'http://localhost/b')).toBe(page);
    expect(loaded).toEqual(['http://localhost/b']);
  });

  it('asks ctx.restore on a flow step and never loads the address', async () => {
    const { page, loaded } = fakePage('http://localhost/checkout');
    const replayed = fakePage('http://localhost/checkout').page;
    const restore = vi.fn(async () => replayed);
    const ctx: ReloadCtx = {
      page,
      url: 'http://localhost/checkout',
      config,
      flowStep: true,
      restore,
    };
    expect(await reloadPageView(ctx, 'http://localhost/checkout#top')).toBe(replayed);
    expect(restore).toHaveBeenCalledTimes(1);
    expect(loaded).toEqual([]);
  });

  it('gives nothing on a flow step without restore, or when restore has none left', async () => {
    const { page, loaded } = fakePage('http://localhost/checkout');
    const base: ReloadCtx = { page, url: 'http://localhost/checkout', config, flowStep: true };
    expect(await reloadPageView(base)).toBeUndefined();
    expect(await reloadPageView({ ...base, restore: async () => undefined })).toBeUndefined();
    expect(loaded).toEqual([]);
  });
});
