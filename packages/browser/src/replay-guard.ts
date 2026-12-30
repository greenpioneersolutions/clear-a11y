import type { Page, Route } from 'playwright';
import { isSameDocument } from './session.js';

/**
 * The request guard on every replay of a recorded flow's step (ADR 0035, Amendment 2). A replay
 * page may act for a signed-in account, and engines and joined checks press keys and click on it,
 * so once the replay's own journey has run the runner puts this guard on the page before any
 * engine sees it: requests other than GET and HEAD are aborted, main-frame navigations to another
 * document are answered with an empty `204` (the browser stays on the page), and `window.open`
 * does nothing. The same rules as engine-widgets' press guard and engine-keyboard's overlay probe.
 * Engines may add their own guards on top; theirs run first.
 */

/** What the guard does with one request. */
export type ReplayGuardAction =
  /** Aborted: it would change something, or it is a beacon sent somewhere else. */
  | 'abort'
  /** Aborted, and counted: it was sent to the page's own origin. */
  | 'abort-counted'
  /** Answered with an empty 204, and counted: the page would have left for another document. */
  | 'stay'
  /** Let through to the next handler. */
  | 'pass';

/** One request, as the guard sees it. */
export interface GuardedRequest {
  method: string;
  url: string;
  /** A navigation of the page's main frame. */
  mainFrameNavigation: boolean;
}

const origin = (url: string): string | undefined => {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
};

/**
 * What the guard does with `req` on a page at `pageUrl` that may stay on `allowed` documents.
 * A non-GET request to the page's own origin is counted, because it is the page acting on what an
 * engine did (a form submitted, a setting saved); one sent elsewhere is aborted without counting,
 * because analytics beacons go out on any click. Pure.
 */
export function replayGuardAction(
  req: GuardedRequest,
  pageUrl: string,
  allowed: readonly string[],
): ReplayGuardAction {
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    const own = origin(pageUrl);
    return own !== undefined && origin(req.url) === own ? 'abort-counted' : 'abort';
  }
  if (req.mainFrameNavigation && !allowed.some((u) => isSameDocument(u, req.url))) return 'stay';
  return 'pass';
}

/** Runs in the page: `window.open` does nothing, so a pressed control can't open a window. */
function stubWindowOpen(): void {
  window.open = () => null;
}

export interface ReplayGuard {
  /** Requests and navigations the guard stopped that the page made itself (counted ones). */
  readonly blocked: number;
}

/**
 * Puts the replay guard on `page` (and `window.open` stubbed on its context), allowing it to stay
 * on the `allowed` documents (the step's address and where the replay landed). `onBlocked` is
 * called for every counted request or navigation.
 */
export async function guardReplayPage(
  page: Page,
  allowed: readonly string[],
  onBlocked?: () => void,
): Promise<ReplayGuard> {
  let blocked = 0;
  const count = () => {
    blocked++;
    onBlocked?.();
  };
  const handler = async (route: Route): Promise<void> => {
    const req = route.request();
    let mainFrame = false;
    try {
      mainFrame = req.frame() === page.mainFrame();
    } catch {
      // Service worker requests have no frame (service workers are blocked on replays anyway).
    }
    const action = replayGuardAction(
      {
        method: req.method(),
        url: req.url(),
        mainFrameNavigation: mainFrame && req.isNavigationRequest(),
      },
      page.url(),
      allowed,
    );
    if (action === 'abort' || action === 'abort-counted') {
      if (action === 'abort-counted') count();
      await route.abort('blockedbyclient').catch(() => undefined);
    } else if (action === 'stay') {
      count();
      await route.fulfill({ status: 204, body: '' }).catch(() => undefined);
    } else {
      await route.fallback().catch(() => undefined);
    }
  };
  await page.route('**/*', handler);
  await page.context().addInitScript(stubWindowOpen);
  await page.evaluate(stubWindowOpen).catch(() => undefined);
  return {
    get blocked() {
      return blocked;
    },
  };
}
