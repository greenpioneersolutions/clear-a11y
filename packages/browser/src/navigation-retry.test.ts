import type { Page } from 'playwright';
import {
  gotoAndSettle,
  isInterruptedNavigation,
  NAVIGATION_ATTEMPTS,
  retryInterruptedNavigation,
} from './session.js';

/** Playwright's message when the page's own navigation committed during a `goto`. */
const interrupted = (from: string, to: string) =>
  new Error(`page.goto: Navigation to "${from}" is interrupted by another navigation to "${to}"`);

/**
 * A page that records the addresses it is asked to load. `failures` lists, per `goto` call in
 * order, an error to throw instead (undefined: load it). A thrown interruption moves the page to
 * the address the other navigation went to, as the page's own navigation would.
 */
function fakePage(start: string, failures: Array<{ error: Error; movedTo?: string } | undefined>) {
  let url = start;
  const loaded: string[] = [];
  const waits: string[] = [];
  let call = 0;
  const page = {
    url: () => url,
    on: () => undefined,
    goto: async (to: string) => {
      const failure = failures[call];
      call += 1;
      if (failure) {
        if (failure.movedTo) url = failure.movedTo;
        throw failure.error;
      }
      loaded.push(to);
      url = to;
      return null;
    },
    waitForLoadState: async (state: string) => {
      waits.push(state);
    },
  } as unknown as Page;
  return { page, loaded, waits };
}

describe('isInterruptedNavigation', () => {
  it("knows Playwright's interrupted-navigation error and nothing else", () => {
    expect(isInterruptedNavigation(interrupted('about:blank', 'http://localhost/a?c=gbp'))).toBe(
      true,
    );
    expect(isInterruptedNavigation(new Error('page.goto: net::ERR_CONNECTION_REFUSED'))).toBe(
      false,
    );
    expect(isInterruptedNavigation(new Error('Timeout 30000ms exceeded.'))).toBe(false);
    expect(isInterruptedNavigation('is interrupted by another navigation')).toBe(false);
    expect(isInterruptedNavigation(undefined)).toBe(false);
  });
});

describe('retryInterruptedNavigation', () => {
  const page = { waitForLoadState: vi.fn(async () => undefined) } as unknown as Pick<
    Page,
    'waitForLoadState'
  >;

  it('returns what the navigation returned when nothing interrupts it', async () => {
    const navigate = vi.fn(async () => 'loaded');
    expect(await retryInterruptedNavigation(page, 5_000, navigate)).toBe('loaded');
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('waits for the other navigation to load, then tries again', async () => {
    const waitForLoadState = vi.fn(async () => undefined);
    const navigate = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(interrupted('about:blank', 'http://localhost/a?c=gbp'))
      .mockResolvedValueOnce('loaded');
    expect(await retryInterruptedNavigation({ waitForLoadState }, 30_000, navigate)).toBe('loaded');
    expect(navigate).toHaveBeenCalledTimes(2);
    // Bounded: at most 5 seconds, less when the caller's timeout is shorter.
    expect(waitForLoadState).toHaveBeenCalledWith('load', { timeout: 5_000 });
  });

  it('goes on when waiting for the other document fails', async () => {
    const waitForLoadState = vi.fn(async () => {
      throw new Error('Timeout 2000ms exceeded.');
    });
    const navigate = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(interrupted('http://localhost/a', 'http://localhost/a?c=usd'))
      .mockResolvedValueOnce('loaded');
    expect(await retryInterruptedNavigation({ waitForLoadState }, 2_000, navigate)).toBe('loaded');
    expect(waitForLoadState).toHaveBeenCalledWith('load', { timeout: 2_000 });
  });

  it('throws any other error at once', async () => {
    const refused = new Error('page.goto: net::ERR_CONNECTION_REFUSED');
    const navigate = vi.fn(async () => {
      throw refused;
    });
    await expect(retryInterruptedNavigation(page, 5_000, navigate)).rejects.toBe(refused);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('gives up after a bounded number of attempts', async () => {
    const last = interrupted('http://localhost/a', 'http://localhost/a?refresh=3');
    const navigate = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(interrupted('http://localhost/a', 'http://localhost/a?refresh=1'))
      .mockRejectedValueOnce(interrupted('http://localhost/a', 'http://localhost/a?refresh=2'))
      .mockRejectedValueOnce(last);
    await expect(retryInterruptedNavigation(page, 5_000, navigate)).rejects.toBe(last);
    expect(navigate).toHaveBeenCalledTimes(NAVIGATION_ATTEMPTS);
  });
});

describe('gotoAndSettle when the page navigates itself', () => {
  it('loads the address after the step through about:blank was interrupted', async () => {
    // A probe changed a select; the page's own navigation to ?c=gbp committed while the reset
    // was going to about:blank (the CI failure on states/context-change-on-input-coincidental).
    const url = 'http://localhost/shop.html';
    const { page, loaded, waits } = fakePage(url, [
      { error: interrupted('about:blank', `${url}?c=gbp`), movedTo: `${url}?c=gbp` },
    ]);
    await gotoAndSettle(page, url, 5_000);
    // The page is at ?c=gbp now, another document: no step through about:blank is needed.
    expect(loaded).toEqual([url]);
    expect(page.url()).toBe(url);
    expect(waits[0]).toBe('load');
  });

  it('steps through about:blank again when the page navigated back to the same document', async () => {
    const url = 'http://localhost/shop.html';
    const { page, loaded } = fakePage(url, [
      { error: interrupted('about:blank', url), movedTo: url },
    ]);
    await gotoAndSettle(page, url, 5_000);
    expect(loaded).toEqual(['about:blank', url]);
  });

  it('loads the address again when its own load was interrupted', async () => {
    const url = 'http://localhost/shop.html';
    const { page, loaded } = fakePage('http://localhost/other.html', [
      { error: interrupted(url, 'http://localhost/other.html?late=1') },
    ]);
    await gotoAndSettle(page, url, 5_000);
    expect(loaded).toEqual([url]);
  });

  it('throws an error that is not an interruption', async () => {
    const url = 'http://localhost/shop.html';
    const refused = new Error('page.goto: net::ERR_CONNECTION_REFUSED');
    const { page, loaded } = fakePage('about:blank', [{ error: refused }]);
    await expect(gotoAndSettle(page, url, 5_000)).rejects.toBe(refused);
    expect(loaded).toEqual([]);
  });
});
