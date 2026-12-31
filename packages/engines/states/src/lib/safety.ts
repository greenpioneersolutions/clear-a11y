import { isUnsafeToActivate, NEVER_PRESS_PATTERN } from '@clear-a11y/core';
import type { Page } from '@clear-a11y/browser';

/**
 * Accessible names of controls the explorer never activates. Exploring must not change data on
 * the site being scanned, end the session or spend money. It is the never-press list every engine
 * shares (`NEVER_PRESS_PHRASES` in `@clear-a11y/core`, #119), as a pattern that can be sent into
 * the page as `.source` (`new RegExp(source, 'i')`).
 */
export const DESTRUCTIVE_NAME: RegExp = NEVER_PRESS_PATTERN;

/** True when a control's name holds a never-press phrase (`isUnsafeToActivate`). Pure. */
export function isDestructiveName(name: string): boolean {
  return isUnsafeToActivate(name);
}

/** `isDestructiveName` for helpers that take a name pattern (`{ test }`), read in Node. */
export const DESTRUCTIVE_NAME_CHECK: { test(text: string): boolean } = {
  test: (text) => isUnsafeToActivate(text),
};

/**
 * Reads again in Node the names of items the page picked with `DESTRUCTIVE_NAME` alone. The pattern
 * can't see a word split by a zero-width character ("Del\u200bete") or written in full-width
 * letters; the word reader (`isUnsafeToActivate`) can. An item is refused when any of its names is
 * destructive. Pure.
 */
export function recheckNames<T>(
  items: readonly T[],
  namesOf: (item: T) => readonly (string | undefined)[],
): { kept: T[]; refused: T[] } {
  const kept: T[] = [];
  const refused: T[] = [];
  for (const item of items) {
    if (namesOf(item).some((n) => n !== undefined && isUnsafeToActivate(n))) refused.push(item);
    else kept.push(item);
  }
  return { kept, refused };
}

// The commit-like word list lives in core (ADR 0035): the runner checks a flow's own steps with it,
// and every engine that presses controls on a flow page skips the same names.
export {
  COMMIT_PHRASES,
  isCommitLikeName,
  isSafeToActivateOnFlow,
  nameWords,
} from '@clear-a11y/core';

export interface RequestInfo {
  method: string;
  url: string;
  isNavigation: boolean;
  isMainFrame: boolean;
}

const withoutHash = (u: string): string => {
  try {
    const url = new URL(u);
    url.hash = '';
    return url.href;
  } catch {
    return u;
  }
};

/**
 * Route guard decision while exploring or replaying a state. Aborts every non-GET request (form
 * posts, API writes) and any main-frame navigation away from the page being explored (another
 * origin, path or query; a change of `#hash` only is fine). Pure.
 */
export function shouldAbort(request: RequestInfo, pageUrl: string): boolean {
  if (request.method.toUpperCase() !== 'GET' && request.method.toUpperCase() !== 'HEAD') {
    return true;
  }
  if (request.isNavigation && request.isMainFrame) {
    return withoutHash(request.url) !== withoutHash(pageUrl);
  }
  return false;
}

/** Same document? (Ignores the hash.) Pure. */
export function sameDocument(a: string, b: string): boolean {
  return withoutHash(a) === withoutHash(b);
}

type RouteHandler = Parameters<Page['route']>[1];
/** The URL each page is guarded for, and the handler, so only that handler is ever removed. */
const guarded = new WeakMap<Page, { url: string; handler: RouteHandler }>();

/**
 * Installs the route guard on `page` for `pageUrl` (idempotent). It stays for the life of the page,
 * so engines that run on a replayed state cannot post data or navigate away either.
 */
export async function installRouteGuard(page: Page, pageUrl: string): Promise<void> {
  const current = guarded.get(page);
  if (current?.url === pageUrl) return;
  // Only this guard's own handler: other routes on the page (another engine's guard, the replay
  // guard's counting) stay.
  if (current) await page.unroute('**/*', current.handler).catch(() => undefined);
  const handler: RouteHandler = async (route) => {
    const req = route.request();
    let isMainFrame = false;
    try {
      isMainFrame = req.frame() === page.mainFrame();
    } catch {
      // Service worker requests have no frame.
    }
    const isNavigation = req.isNavigationRequest();
    const abort = shouldAbort(
      { method: req.method(), url: req.url(), isNavigation, isMainFrame },
      pageUrl,
    );
    // A blocked main-frame navigation (link, form post) is answered locally with 204 No Content:
    // browsers then stay on the current document instead of showing an error page.
    const done = !abort
      ? route.fallback()
      : isNavigation && isMainFrame
        ? route.fulfill({ status: 204, body: '' })
        : route.abort('blockedbyclient');
    await done.catch(() => undefined);
  };
  guarded.set(page, { url: pageUrl, handler });
  await page.route('**/*', handler);
}
