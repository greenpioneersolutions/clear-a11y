import { markListenedElements, type Page } from '@clear-a11y/browser';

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
 * (`markListenedElements` from `@clear-a11y/browser`: the whole tree, piercing shadow roots).
 * Listeners on `window`, `document` and `<body>` are delegation and are ignored. At most
 * `max * 4` targets are examined. Returns how many were marked; `failed` when the DevTools read
 * did not work (the other trigger sources still run).
 */
export async function markHoverListeners(
  page: Page,
  max: number,
): Promise<{ marked: number; failed: boolean }> {
  const { marked, failed } = await markListenedElements(page, {
    events: HOVER_EVENTS,
    mark: MARK_TARGET,
    max,
  });
  return { marked, failed };
}
