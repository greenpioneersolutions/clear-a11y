import type { PageContext } from '@clear-a11y/browser';
import type { WalkResult } from './walker.js';

/**
 * Rule id of the pass engine-keyboard records for a scrolling box the browser itself put in the
 * Tab order (no `tabindex`, nothing focusable inside) and that the arrow keys scrolled. The runner
 * uses it to settle axe's `scrollable-region-focusable` result (see `settleScrollRegions` in
 * `@clear-a11y/runner`); it never resolves a finding on its own.
 */
export const SCROLL_REGION_REACHED = 'keyboard/scroll-region-reached';

/** Most scrolling boxes checked per page state. */
const MAX_SCROLLERS = 10;
/** Wait after an arrow key for the box to scroll (smooth scrolling included). */
const SCROLL_WAIT_MS = 250;

/** A Tab stop that is a scrolling box with no `tabindex` of its own. */
export interface BrowserScroller {
  selector: string;
  /** The direction it scrolls in: `y` (Down Arrow) when it scrolls both ways. */
  axis: 'x' | 'y';
}

/**
 * Runs in the page: the walk's stops that are scrolling boxes the browser put in the Tab order
 * itself: no `tabindex` attribute, not a control or a frame, `overflow` `auto` or `scroll` on an
 * axis with content outside the box. Recent Chromium and Firefox focus such boxes when nothing
 * inside them can take focus; Safari doesn't.
 */
export function browserScrollers(selectors: string[]): BrowserScroller[] {
  const h = window.__clearA11y;
  if (!h) return [];
  const NATIVE =
    'a[href], area[href], button, input, select, textarea, iframe, summary, audio, video, [contenteditable]';
  const scrolls = (value: string) => value === 'auto' || value === 'scroll' || value === 'overlay';
  const out: BrowserScroller[] = [];
  for (const selector of selectors) {
    const el = h.query(selector);
    if (!(el instanceof HTMLElement)) continue;
    if (el === document.body || el === document.documentElement) continue;
    if (el.hasAttribute('tabindex') || el.matches(NATIVE)) continue;
    const s = getComputedStyle(el);
    const y = scrolls(s.overflowY) && el.scrollHeight > el.clientHeight + 1;
    const x = scrolls(s.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if (!x && !y) continue;
    out.push({ selector, axis: y ? 'y' : 'x' });
    if (out.length >= 10) break;
  }
  return out;
}

/** Runs in the page: focuses the box and returns its scroll position, or null when it can't take focus. */
function focusScroller(selector: string): { top: number; left: number } | null {
  const h = window.__clearA11y;
  const el = h?.query(selector) as HTMLElement | null;
  if (!h || !el) return null;
  el.focus({ preventScroll: true });
  if (h.deepActive() !== el) return null;
  return { top: el.scrollTop, left: el.scrollLeft };
}

/** Runs in the page: the box's scroll position now, after which it is put back and blurred. */
function readAndRestore(args: {
  selector: string;
  top: number;
  left: number;
}): { top: number; left: number } | null {
  const el = window.__clearA11y?.query(args.selector) as HTMLElement | null;
  if (!el) return null;
  const now = { top: el.scrollTop, left: el.scrollLeft };
  el.scrollTop = args.top;
  el.scrollLeft = args.left;
  el.blur();
  return now;
}

/**
 * For axe's `scrollable-region-focusable` (2.1.1): the scrolling boxes the Tab walk stopped on
 * although they have no `tabindex` (the browser made them focusable). Each is focused and given
 * one Down Arrow (Right Arrow when it only scrolls sideways); when it scrolled, a pass
 * `keyboard/scroll-region-reached` is recorded on it with the Tab stop and the key, and the box is
 * scrolled back. A box that can't take focus or doesn't scroll gets nothing, so axe's result
 * stands. Exported for tests.
 */
export async function checkScrollRegions(ctx: PageContext, walk: WalkResult): Promise<void> {
  if (!ctx.recordPass) return;
  const { page } = ctx;
  const stops = walk.stops.filter((s) => !s.dropped && !s.selector.includes('>>>'));
  if (!stops.length) return;
  const scrollers = await page
    .evaluate(
      browserScrollers,
      stops.map((s) => s.selector),
    )
    .catch(() => []);
  for (const box of scrollers.slice(0, MAX_SCROLLERS)) {
    const before = await page.evaluate(focusScroller, box.selector).catch(() => null);
    if (!before) continue;
    const key = box.axis === 'y' ? 'ArrowDown' : 'ArrowRight';
    await page.keyboard.press(key);
    await page.waitForTimeout(SCROLL_WAIT_MS);
    const after = await page
      .evaluate(readAndRestore, { selector: box.selector, ...before })
      .catch(() => null);
    if (!after) continue;
    const moved = box.axis === 'y' ? after.top - before.top : after.left - before.left;
    if (moved === 0) continue;
    const stop = stops.find((s) => s.selector === box.selector);
    ctx.recordPass({
      ruleId: SCROLL_REGION_REACHED,
      wcag: ['2.1.1'],
      selector: box.selector,
      evidence: {
        data: {
          reachedBy: 'browser',
          tabStop: stop?.index ?? null,
          key,
          scrolledPx: Math.round(Math.abs(moved)),
        },
      },
    });
  }
}
