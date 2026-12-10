import { getCdpSession, type Page } from '@clear-a11y/browser';
import type { ClickCandidate } from '../rules/click-not-focusable.js';

/** Event types that make an element act like a mouse control. */
export const CLICK_EVENTS = ['click', 'mousedown', 'pointerdown', 'mouseup', 'pointerup'];

export interface ClickCandidateInfo extends ClickCandidate {
  selector: string;
  name: string;
  html: string;
}

declare global {
  interface Window {
    __clearA11yClickTargets?: Set<Element>;
    __clearA11yClickFacts?: (el: Element) => ClickFacts;
  }
}

/** What the rule needs to know about an element besides why it is clickable. */
interface ClickFacts {
  /** The element, an ancestor or a descendant can receive focus (or a `<label>` has a control). */
  focusableNearby: boolean;
  visible: boolean;
  /** Could be a click-not-focusable finding: connected, not body/html, visible, nothing focusable nearby. */
  candidate: boolean;
}

/**
 * Runs in the page: installs `window.__clearA11yClickFacts`, the one test that both the listener
 * marking and the element sweep use, so only elements that could become click-not-focusable
 * findings count toward `keyboard.maxClickCandidates`. An `<a href>`, a `<button>` or anything
 * with `tabindex` (or inside or around one) is never a finding, so it no longer fills the limit.
 * The facts are the ones `classifyClickCandidate` reads, so the rule's results don't change.
 */
function installClickFacts(): void {
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  const FOCUSABLE =
    'a[href], area[href], button, input:not([type=hidden]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const focusable = (el: Element) =>
    el.matches(FOCUSABLE) && !(el as HTMLButtonElement).disabled && h.isVisible(el);
  window.__clearA11yClickFacts = (el: Element): ClickFacts => {
    const label = el.closest('label') as HTMLLabelElement | null;
    // Cheap tests first: most elements on a busy page are links or buttons themselves.
    const focusableNearby =
      el.matches(FOCUSABLE) ||
      !!el.closest(FOCUSABLE) ||
      !!(label && label.control) ||
      Array.from(el.querySelectorAll(FOCUSABLE)).some(focusable);
    const r = el.getBoundingClientRect();
    const visible = h.isVisible(el) && r.width > 0 && r.height > 0;
    const candidate =
      el !== document.body &&
      el !== document.documentElement &&
      el.isConnected &&
      visible &&
      !focusableNearby;
    return { focusableNearby, visible, candidate };
  };
}

/**
 * Called on each listener target (as `this`, through the DevTools protocol): marks it when it
 * could be a finding and `full` is false. Returns whether it could be a finding.
 */
const MARK_TARGET = `function (full) {
  if (!(this instanceof Element) || !window.__clearA11yClickFacts) return false;
  if (!window.__clearA11yClickFacts(this).candidate) return false;
  if (!full) (window.__clearA11yClickTargets ||= new Set()).add(this);
  return true;
}`;

/** Listener targets examined at most, per `max`: bounds the DevTools round trips on huge pages. */
export const LISTENER_EXAMINE_FACTOR = 4;

/**
 * Marks elements that have a click-like listener attached directly to them, using the DevTools
 * protocol (`DOMDebugger.getEventListeners` over the whole tree). Listeners on `window`,
 * `document` and `<body>` are delegation and are ignored. Only targets that could be findings
 * are marked, at most `max`. Returns `'left'` when targets were left unexamined or unmarked (a
 * further target that could be a finding, or targets past `max * LISTENER_EXAMINE_FACTOR`),
 * `'failed'` when the DevTools read gave no document object (nothing was examined), else `'done'`.
 * A thrown DevTools error propagates; `collectClickCandidates` turns it into `'failed'`.
 */
export async function markListenerTargets(
  page: Page,
  max: number,
): Promise<'left' | 'done' | 'failed'> {
  const cdp = await getCdpSession(page);
  try {
    await cdp.send('DOM.getDocument', { depth: 0 });
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'document' });
    if (!result.objectId) return 'failed';
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
      objectId: result.objectId,
      depth: -1,
      pierce: true,
    });
    const all = [
      ...new Set(
        listeners
          .filter((l) => CLICK_EVENTS.includes(l.type) && l.backendNodeId !== undefined)
          .map((l) => l.backendNodeId as number),
      ),
    ];
    let marked = 0;
    for (const [i, backendNodeId] of all.entries()) {
      if (i >= max * LISTENER_EXAMINE_FACTOR) return 'left';
      const { object } = await cdp
        .send('DOM.resolveNode', { backendNodeId })
        .catch(() => ({ object: undefined }));
      if (!object?.objectId) continue;
      const full = marked >= max;
      const { result: counted } = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: MARK_TARGET,
        arguments: [{ value: full }],
        returnByValue: true,
      });
      if (counted.value !== true) continue;
      // One more target that could be a finding than the limit allows: it was left out.
      if (full) return 'left';
      marked += 1;
    }
    return 'done';
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/**
 * Runs in the page: turns marked listeners, onclick and pointer cursors into candidates. Only
 * elements that could be findings (`__clearA11yClickFacts`) are kept, at most `max` in all.
 * `poolFull` says the element sweep found one more such element than the limit allows.
 */
function analyzeClickCandidates(max: number): {
  candidates: ClickCandidateInfo[];
  poolFull: boolean;
} {
  const h = window.__clearA11y;
  const facts = window.__clearA11yClickFacts;
  if (!h || !facts) throw new Error('helpers not installed');
  const listened = window.__clearA11yClickTargets ?? new Set<Element>();
  const pointer = (el: Element) => getComputedStyle(el).cursor === 'pointer';
  const onclick = (el: Element) =>
    el.hasAttribute('onclick') || typeof (el as HTMLElement).onclick === 'function';

  const pool: Element[] = [];
  for (const el of listened) {
    if (pool.length >= max) break;
    if (facts(el).candidate) pool.push(el);
  }
  let poolFull = false;
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (listened.has(el)) continue;
    // The topmost element of a pointer-cursor region, or an element with an onclick handler.
    const clickable =
      onclick(el) || (pointer(el) && !(el.parentElement && pointer(el.parentElement)));
    if (!clickable || !facts(el).candidate) continue;
    if (pool.length >= max) {
      poolFull = true;
      break;
    }
    pool.push(el);
  }

  return {
    candidates: pool.map((el) => {
      const { focusableNearby, visible } = facts(el);
      return {
        selector: h.selector(el),
        name: ((el as HTMLElement).innerText ?? el.textContent ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80),
        html: h.snippet(el),
        hasListener: listened.has(el),
        hasOnclick: onclick(el),
        pointerCursor: pointer(el),
        focusableNearby,
        visible,
      };
    }),
    poolFull,
  };
}

/** What one click-candidate read saw, for `clickReadCapped`. */
export interface ClickRead {
  /** Listener targets were left unexamined or unmarked (`markListenerTargets`). */
  listenersLeft: boolean;
  /** The in-page element sweep found more candidates than the limit allows. */
  poolFull: boolean;
}

/**
 * Pure: did `keyboard.maxClickCandidates` cut the read? Only elements that could be
 * click-not-focusable findings count toward the limit, and a read that exactly fills it is not
 * cut: true only when such elements were really left unexamined.
 */
export function clickReadCapped(read: ClickRead): boolean {
  return read.listenersLeft || read.poolFull;
}

/**
 * Collects elements that act like mouse controls and could be click-not-focusable findings, with
 * the facts the rule needs. `truncated` says `max` cut the read (`clickReadCapped`).
 * `listenersFailed` says the DevTools listener read failed, so listener-only targets (no `onclick`,
 * no pointer cursor) were never examined; the in-page sweep still ran. `listenerError` says why.
 */
export async function collectClickCandidates(
  page: Page,
  max: number,
): Promise<{
  candidates: ClickCandidateInfo[];
  truncated: boolean;
  listenersFailed: boolean;
  listenerError?: string;
}> {
  await page.evaluate(installClickFacts);
  let listenerError: string | undefined;
  const listeners = await markListenerTargets(page, max).catch((err: unknown) => {
    listenerError = String(err);
    return 'failed' as const;
  });
  if (listeners === 'failed') listenerError ??= 'no document object';
  const { candidates, poolFull } = await page.evaluate(analyzeClickCandidates, max);
  return {
    candidates,
    truncated: clickReadCapped({ listenersLeft: listeners === 'left', poolFull }),
    listenersFailed: listeners === 'failed',
    ...(listenerError ? { listenerError } : {}),
  };
}
