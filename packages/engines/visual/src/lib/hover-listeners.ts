import { getCdpSession, type Page } from '@clear-a11y/browser';

/**
 * Event types that show content when the pointer rests on an element or focus moves to it: the
 * listeners behind tooltips built only with script (no ARIA, no data attribute, no CSS rule).
 */
export const HOVER_EVENTS = [
  'mouseenter',
  'mouseover',
  'pointerenter',
  'pointerover',
  'focusin',
  'focus',
];

declare global {
  interface Window {
    /** Elements with a hover or focus listener of their own, marked by `markHoverListeners`. */
    __ca11yHoverListened?: Set<Element>;
  }
}

/**
 * Called on each listener target (as `this`, through the DevTools protocol): marks it when it is
 * an element that is drawn and smaller than half the viewport. Big containers (a whole section
 * with a `mouseover` for analytics) are not tooltip triggers. Returns whether it was marked.
 */
const MARK_TARGET = `function () {
  if (!(this instanceof Element)) return false;
  if (this === document.body || this === document.documentElement) return false;
  var r = this.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  if (r.width * r.height > (window.innerWidth * window.innerHeight) / 2) return false;
  (window.__ca11yHoverListened || (window.__ca11yHoverListened = new Set())).add(this);
  return true;
}`;

/**
 * Marks up to `max` elements that have a hover or focus listener attached to them directly
 * (`DOMDebugger.getEventListeners` over the whole tree, piercing shadow roots), the way
 * engine-keyboard reads click listeners. Listeners on `window`, `document` and `<body>` are
 * delegation and are ignored. At most `max * 4` targets are examined. Returns how many were
 * marked; `failed` when the DevTools read did not work (the other trigger sources still run).
 */
export async function markHoverListeners(
  page: Page,
  max: number,
): Promise<{ marked: number; failed: boolean }> {
  if (max <= 0) return { marked: 0, failed: false };
  const cdp = await getCdpSession(page);
  try {
    await cdp.send('DOM.getDocument', { depth: 0 });
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'document' });
    if (!result.objectId) return { marked: 0, failed: true };
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
      objectId: result.objectId,
      depth: -1,
      pierce: true,
    });
    const targets = [
      ...new Set(
        listeners
          .filter((l) => HOVER_EVENTS.includes(l.type) && l.backendNodeId !== undefined)
          .map((l) => l.backendNodeId as number),
      ),
    ];
    let marked = 0;
    for (const [i, backendNodeId] of targets.entries()) {
      if (marked >= max || i >= max * 4) break;
      const { object } = await cdp
        .send('DOM.resolveNode', { backendNodeId })
        .catch(() => ({ object: undefined }));
      if (!object?.objectId) continue;
      const { result: ok } = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: MARK_TARGET,
        returnByValue: true,
      });
      if (ok.value === true) marked++;
    }
    return { marked, failed: false };
  } catch {
    return { marked: 0, failed: true };
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}
