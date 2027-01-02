import { isSameDocument, type Page } from '@clear-a11y/browser';
import { isUnsafeToActivate } from '@clear-a11y/core';
import type { Driver } from './driver.js';
import { openIsReplaceable } from './window-open-guard.js';

/**
 * True when a control's name says pressing it could change data, end the session or spend money:
 * the engine never clicks or presses keys on it. It is the never-press list every engine shares
 * (`isUnsafeToActivate` and `NEVER_PRESS_PHRASES` in `@clear-a11y/core`, #119), read as whole
 * words in linear time. Pure.
 */
export function isDestructiveName(name: string): boolean {
  return isUnsafeToActivate(name);
}

interface SavedStorage {
  cookies: Awaited<ReturnType<ReturnType<Page['context']>['cookies']>>;
  local: [string, string][];
  session: [string, string][];
}

/** Runs in the page: the origin's localStorage and sessionStorage entries. */
function readStorage(): { local: [string, string][]; session: [string, string][] } {
  const entries = (s: Storage): [string, string][] => {
    const out: [string, string][] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k !== null) out.push([k, s.getItem(k) ?? '']);
    }
    return out;
  };
  try {
    return { local: entries(localStorage), session: entries(sessionStorage) };
  } catch {
    return { local: [], session: [] };
  }
}

/** Runs in the page: replaces the origin's storage with what was saved. */
function writeStorage(saved: { local: [string, string][]; session: [string, string][] }): void {
  try {
    localStorage.clear();
    for (const [k, v] of saved.local) localStorage.setItem(k, v);
    sessionStorage.clear();
    for (const [k, v] of saved.session) sessionStorage.setItem(k, v);
  } catch {
    // Storage blocked (sandboxed or opaque origin): nothing was written either.
  }
}

declare global {
  interface Window {
    /** How many times the page called `window.open` while a guard was on. */
    __ca11yWidgetsOpened?: number;
  }
}

/** Runs in the page: `window.open` only counts calls, so a pressed control can't open a window. */
function countWindowOpens(): void {
  const stub = () => {
    window.__ca11yWidgetsOpened = (window.__ca11yWidgetsOpened ?? 0) + 1;
    return null;
  };
  Object.defineProperty(stub, '__ca11yOpenStub', { value: true });
  window.open = stub;
}

/**
 * Stubs `window.open` on the loaded page (counting calls), only while it is the browser's own or
 * a check's stub: a page that declares its own global `open` (an APG menu button's `open(0)`)
 * keeps it, so its keys still work, and calling it opens no window (#583).
 */
async function stubWindowOpen(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      window.__ca11yWidgetsOpened ??= 0;
    })
    .catch(() => undefined);
  if (await openIsReplaceable(page)) await page.evaluate(countWindowOpens).catch(() => undefined);
}

/**
 * The safety rules for scripts that click and press keys on controls the engine knows nothing
 * about (custom controls, unmarked widgets), the same ones engine-keyboard's overlay probe uses:
 * requests other than GET and HEAD are aborted, navigations to another document are answered
 * with an empty `204` (so the browser stays on the page), `window.open` does nothing (a page's
 * own global `open` is left alone), and
 * cookies, localStorage and sessionStorage are put back before every fresh load and at the end.
 * The guard counts the navigations it stopped, so a link-like control whose only effect is to go
 * to another page still counts as doing something. Requests are not counted: analytics beacons
 * and polling fire on their own or on any click, so they would make a dead control look alive.
 */
export class PressGuard {
  /** Main-frame navigations to another document, answered with an empty 204. */
  navigations = 0;
  private saved: SavedStorage | null = null;
  private readonly base: string;
  /** The page the route is on: on a flow step each fresh page is a new one (a replay). */
  private routed: { page: Page; route: Parameters<Page['route']>[1] } | null = null;

  private constructor(private readonly drv: Driver) {
    // The address the page landed on (after a redirect it differs from the one requested).
    this.base = drv.page.url();
  }

  private routeFor(page: Page): Parameters<Page['route']>[1] {
    const allowed = [this.drv.ctx.url, this.base];
    return async (route) => {
      const req = route.request();
      const method = req.method().toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') {
        await route.abort('blockedbyclient').catch(() => undefined);
        return;
      }
      let mainFrame = false;
      try {
        mainFrame = req.frame() === page.mainFrame();
      } catch {
        // Service worker requests have no frame.
      }
      if (
        req.isNavigationRequest() &&
        mainFrame &&
        !allowed.some((u) => isSameDocument(u, req.url()))
      ) {
        this.navigations++;
        await route.fulfill({ status: 204, body: '' }).catch(() => undefined);
        return;
      }
      await route.fallback().catch(() => undefined);
    };
  }

  /** Puts the route on `page`, taking it off the page it was on. */
  private async guard(page: Page): Promise<void> {
    if (this.routed?.page === page) return;
    await this.unguard();
    const route = this.routeFor(page);
    this.routed = { page, route };
    await page.route('**/*', route);
  }

  private async unguard(): Promise<void> {
    const routed = this.routed;
    this.routed = null;
    if (routed) await routed.page.unroute('**/*', routed.route).catch(() => undefined);
  }

  /** Installs the guard on the driver's page. Call `dispose()` when done. */
  static async install(drv: Driver): Promise<PressGuard> {
    await drv.fresh();
    const guard = new PressGuard(drv);
    const page = drv.page;
    // On a recorded flow's step every fresh page is a replay in a new browser context (ADR 0035,
    // section 4): there is nothing to put back, and one context's cookies never go into another.
    guard.saved = drv.ctx.flowStep
      ? null
      : await page
          .context()
          .cookies()
          .then(async (cookies) => ({ cookies, ...(await page.evaluate(readStorage)) }))
          .catch(() => null);
    await guard.guard(page);
    await stubWindowOpen(page);
    return guard;
  }

  /**
   * Puts storage back, then a fresh load of the page (a replay on a flow step, guarded like the
   * first) with `window.open` stubbed.
   */
  async fresh(): Promise<void> {
    await this.restore();
    await this.drv.fresh();
    await this.guard(this.drv.page);
    await stubWindowOpen(this.drv.page);
  }

  /** `window.open` calls on the current document. */
  async opened(): Promise<number> {
    return this.drv.page.evaluate(() => window.__ca11yWidgetsOpened ?? 0).catch(() => 0);
  }

  async dispose(): Promise<void> {
    await this.unguard();
    await this.restore();
    // Whatever the last action left behind, the next script starts from a clean load.
    this.drv.touch();
  }

  private async restore(): Promise<void> {
    const saved = this.saved;
    if (!saved) return;
    const page = this.drv.page;
    try {
      await page.context().clearCookies();
      if (saved.cookies.length) await page.context().addCookies(saved.cookies);
      await page.evaluate(writeStorage, { local: saved.local, session: saved.session });
    } catch {
      // A page that went away or blocks storage: the next fresh load starts over anyway.
    }
  }
}
