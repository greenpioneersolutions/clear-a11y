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
  }
}

/**
 * Marks every element that has a click-like listener attached directly to it, using the
 * DevTools protocol (`DOMDebugger.getEventListeners` over the whole tree). Listeners on
 * `window`, `document` and `<body>` are delegation and are ignored. Marks at most `max` and
 * returns how many listener targets there were.
 */
async function markListenerTargets(page: Page, max: number): Promise<number> {
  const cdp = await getCdpSession(page);
  try {
    await cdp.send('DOM.getDocument', { depth: 0 });
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'document' });
    if (!result.objectId) return 0;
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
    for (const backendNodeId of all.slice(0, max)) {
      const { object } = await cdp
        .send('DOM.resolveNode', { backendNodeId })
        .catch(() => ({ object: undefined }));
      if (!object?.objectId) continue;
      await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration:
          'function () { if (this instanceof Element) { (window.__clearA11yClickTargets ||= new Set()).add(this); } }',
      });
    }
    return all.length;
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/**
 * Runs in the page: turns marked listeners, onclick and pointer cursors into candidates.
 * `poolFull` says the element sweep stopped at its limit with elements left unswept.
 */
function analyzeClickCandidates(max: number): {
  candidates: ClickCandidateInfo[];
  poolFull: boolean;
} {
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  const listened = window.__clearA11yClickTargets ?? new Set<Element>();
  const FOCUSABLE =
    'a[href], area[href], button, input:not([type=hidden]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const focusable = (el: Element) =>
    el.matches(FOCUSABLE) && !(el as HTMLButtonElement).disabled && h.isVisible(el);
  const pointer = (el: Element) => getComputedStyle(el).cursor === 'pointer';

  const pool = new Set<Element>(listened);
  let poolFull = false;
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (pool.size >= max * 4) {
      poolFull = true;
      break;
    }
    if (el.hasAttribute('onclick') || typeof (el as HTMLElement).onclick === 'function') {
      pool.add(el);
    } else if (pointer(el) && !(el.parentElement && pointer(el.parentElement))) {
      pool.add(el); // topmost element of a pointer-cursor region
    }
  }

  const out: ClickCandidateInfo[] = [];
  for (const el of pool) {
    if (out.length >= max) break;
    if (el === document.body || el === document.documentElement || !el.isConnected) continue;
    const label = el.closest('label') as HTMLLabelElement | null;
    const focusableNearby =
      el.matches(FOCUSABLE) ||
      !!el.closest(FOCUSABLE) ||
      Array.from(el.querySelectorAll(FOCUSABLE)).some(focusable) ||
      !!(label && label.control);
    const r = el.getBoundingClientRect();
    out.push({
      selector: h.selector(el),
      name: ((el as HTMLElement).innerText ?? el.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80),
      html: h.snippet(el),
      hasListener: listened.has(el),
      hasOnclick: el.hasAttribute('onclick') || typeof (el as HTMLElement).onclick === 'function',
      pointerCursor: pointer(el),
      focusableNearby,
      visible: h.isVisible(el) && r.width > 0 && r.height > 0,
    });
  }
  return { candidates: out, poolFull };
}

/** What one click-candidate read saw, for `clickReadCapped`. */
export interface ClickRead {
  /** Elements with a click-like listener of their own (before the `max` limit). */
  listenerTargets: number;
  /** The in-page element sweep stopped at its limit. */
  poolFull: boolean;
  /** Candidates returned. */
  candidates: number;
}

/**
 * Pure: did `keyboard.maxClickCandidates` (`max`) cut the read? True when listener targets
 * past `max` went unmarked, the element sweep stopped at its limit, or the read filled `max`
 * (a full read counts: the code can't tell whether more candidates were left).
 */
export function clickReadCapped(read: ClickRead, max: number): boolean {
  return read.listenerTargets > max || read.poolFull || read.candidates >= max;
}

/**
 * Collects elements that act like mouse controls, with the facts the rule needs. `truncated`
 * says `max` cut the read (`clickReadCapped`).
 */
export async function collectClickCandidates(
  page: Page,
  max: number,
): Promise<{ candidates: ClickCandidateInfo[]; truncated: boolean }> {
  const listenerTargets = await markListenerTargets(page, max).catch(() => 0);
  const { candidates, poolFull } = await page.evaluate(analyzeClickCandidates, max);
  return {
    candidates,
    truncated: clickReadCapped({ listenerTargets, poolFull, candidates: candidates.length }, max),
  };
}
