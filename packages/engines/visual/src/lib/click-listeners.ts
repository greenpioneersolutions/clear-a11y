import { CLICK_EVENTS, markListenedElements, type Page } from '@clear-a11y/browser';

/** Most elements with a click listener of their own marked per measurement (2.5.8). */
export const MAX_CLICK_LISTENERS = 100;

declare global {
  interface Window {
    /** Elements with a click-like listener of their own, marked by `markClickListeners`. */
    __ca11yClickListened?: Set<Element>;
    /**
     * Every drawn element of the top document (open shadow roots too) with a click-like listener
     * of its own, big ones included: the parents whose children a listener may act on (#562).
     */
    __ca11yClickDelegates?: Set<Element>;
  }
}

/**
 * Called on each listener target (as `this`, through the DevTools protocol): marks it when it is
 * an element of the top document (not `<html>` or `<body>`) that is drawn and smaller than half
 * the viewport. A listener on a big container is delegation: it doesn't say which spot inside
 * takes the click. Every drawn element it sees, big or small, is also kept as a possible
 * delegating parent (#562), whose children the probe may take as targets. Returns whether it was
 * marked as a target.
 */
const MARK_TARGET = `function () {
  if (!(this instanceof Element)) return false;
  if (this === document.body || this === document.documentElement) return false;
  if (this.ownerDocument !== document) return false;
  // Inside a closed shadow root: no selector can name it, and the page's own scripts can't reach it.
  for (var root = this.getRootNode(); root !== document; root = root.host.getRootNode()) {
    if (!root || !root.host || root.host.shadowRoot !== root) return false;
  }
  var r = this.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  (window.__ca11yClickDelegates || (window.__ca11yClickDelegates = new Set())).add(this);
  if (r.width * r.height > (window.innerWidth * window.innerHeight) / 2) return false;
  (window.__ca11yClickListened || (window.__ca11yClickListened = new Set())).add(this);
  return true;
}`;

/**
 * Marks, in `window.__ca11yClickListened`, up to `max` elements with a `click`, `mousedown`,
 * `pointerdown`, `mouseup` or `pointerup` listener attached to them directly (open shadow roots
 * included; listeners on `window`, `document`, `<html>` and `<body>` are delegation
 * and are ignored). The marks of an earlier call are cleared first, so they follow the page as it
 * is now. The visual probe's `targets()` turns marked elements that aren't links, buttons or
 * controls into listener-only targets, and reads `window.__ca11yClickDelegates` for the children
 * a parent's listener acts on (#562). `failed` when the DevTools read did not work: the
 * interactive-element targets are still measured.
 */
export async function markClickListeners(
  page: Page,
  max = MAX_CLICK_LISTENERS,
): Promise<{ marked: number; failed: boolean }> {
  await page.evaluate(() => {
    window.__ca11yClickListened = new Set();
    window.__ca11yClickDelegates = new Set();
  });
  const { marked, failed } = await markListenedElements(page, {
    events: CLICK_EVENTS,
    mark: MARK_TARGET,
    max,
  });
  return { marked, failed };
}
