import type { BrowserContext, Page, Route } from 'playwright';
import { isSameDocument } from './session.js';

/**
 * The request guard on every replay of a recorded flow's step (ADR 0035, Amendment 2). A replay
 * page may act for a signed-in account, and engines and joined checks press keys and click on it,
 * so once the replay's own journey has run the runner puts this guard on the replay's browser
 * context (each replay has its own) before any engine sees the page:
 *
 * - requests other than GET and HEAD are aborted, from any page or frame of the context;
 * - navigations of any frame to another document are answered with an empty `204`, so the page
 *   and its frames stay where they are;
 * - every page opened from then on (a `target=_blank` link or form, `window.open`) is closed at
 *   once, and `window.open` does nothing;
 * - WebSocket messages are dropped (`prepareReplayContext` wraps `send` before the journey, and
 *   the guard turns the wrapper on).
 *
 * The same rules as engine-widgets' press guard and engine-keyboard's overlay probe. Engines may
 * add their own page routes on top; page routes run before context routes.
 *
 * What the guard stops is counted (`ReplayGuard.blocked`), so the runner can record an engine
 * that set it off as not finished: a blocked request, a frame kept from navigating, a page closed,
 * a WebSocket message dropped. Requests Playwright types as `ping` (`navigator.sendBeacon`,
 * `<a ping>`) are aborted without counting, because telemetry and heartbeats go out on their own
 * or on any click and would mark every engine as not finished.
 */

/** What the guard does with one request. */
export type ReplayGuardAction =
  /** Aborted without counting: telemetry (`ping`). */
  | 'abort'
  /** Aborted, and counted: a request that could change something. */
  | 'abort-counted'
  /** Answered with an empty 204, and counted: a frame would have gone to another document. */
  | 'stay'
  /** Let through to the next handler. */
  | 'pass';

/** One request, as the guard sees it. */
export interface GuardedRequest {
  method: string;
  url: string;
  /** A navigation of a frame (the main frame, an iframe, or a new page's). */
  navigation: boolean;
  /** Playwright's `resourceType()`: `ping` for `sendBeacon` and `<a ping>`. */
  resourceType?: string;
}

/**
 * What the guard does with `req`, when frames may stay on the `allowed` documents (the step's
 * address and where the replay landed). Pure.
 */
export function replayGuardAction(
  req: GuardedRequest,
  allowed: readonly string[],
): ReplayGuardAction {
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return req.resourceType === 'ping' ? 'abort' : 'abort-counted';
  }
  if (req.navigation && !allowed.some((u) => isSameDocument(u, req.url))) return 'stay';
  return 'pass';
}

declare global {
  interface Window {
    /** Set once a replay is handed to the engines: WebSocket messages are dropped from then on. */
    __ca11yReplayGuarded?: boolean;
    /** Tells the runner the guard dropped something in the page (a WebSocket message). */
    __ca11yReplayBlocked?: () => Promise<void>;
  }
}

/**
 * Runs in every document of a replay's context, before its scripts: WebSocket messages are sent
 * only until the replay is handed over (`__ca11yReplayGuarded`), then dropped and counted.
 */
function wrapWebSocketSend(): void {
  const proto = window.WebSocket?.prototype;
  if (!proto) return;
  const send = proto.send;
  // A plain assignment: a page library that wraps `send` itself still works, and still calls this.
  proto.send = function guardedSend(this: WebSocket, data: Parameters<WebSocket['send']>[0]) {
    if (window.__ca11yReplayGuarded === true) {
      void window.__ca11yReplayBlocked?.().catch(() => undefined);
      return;
    }
    send.call(this, data);
  };
}

/** Runs in every document once the replay is handed over. */
function setGuarded(): void {
  window.__ca11yReplayGuarded = true;
  window.open = () => null;
}

/**
 * Prepares a fresh replay context before the journey runs: WebSocket `send` is wrapped in every
 * document, so the guard can turn it off at hand-off without touching what the journey does.
 */
export async function prepareReplayContext(context: BrowserContext): Promise<void> {
  await context.addInitScript(wrapWebSocketSend);
}

export interface ReplayGuard {
  /** What the guard stopped so far (requests, navigations, pages, WebSocket messages). */
  readonly blocked: number;
}

/**
 * Puts the replay guard on `page`'s browser context (see above), allowing frames to stay on the
 * `allowed` documents. Pages already open (the journey's own) are left as they are; pages opened
 * from now on are closed at once. `onBlocked` is called for everything counted.
 */
export async function guardReplayPage(
  page: Page,
  allowed: readonly string[],
  onBlocked?: () => void,
): Promise<ReplayGuard> {
  const context = page.context();
  let blocked = 0;
  const count = () => {
    blocked++;
    onBlocked?.();
  };
  const handler = async (route: Route): Promise<void> => {
    const req = route.request();
    const action = replayGuardAction(
      {
        method: req.method(),
        url: req.url(),
        navigation: req.isNavigationRequest(),
        resourceType: req.resourceType(),
      },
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
  await context.route('**/*', handler);
  // From the hand-off on, a page opened by the page (or anything else) is closed at once.
  context.on('page', (opened) => {
    count();
    void opened.close().catch(() => undefined);
  });
  await context.exposeBinding('__ca11yReplayBlocked', () => count());
  await context.addInitScript(setGuarded);
  for (const p of context.pages()) {
    for (const frame of p.frames()) await frame.evaluate(setGuarded).catch(() => undefined);
  }
  return {
    get blocked() {
      return blocked;
    },
  };
}
