import type { PageContext } from '@clear-a11y/browser';
import { readReadingOrder } from '@clear-a11y/engine-at/reading-order';
import type { NarrowReadingOrderDeps } from './narrow-reading-order.js';
import { zoomWalkPageDeps } from './tab-walk-zoom-page.js';

/** Style rules looked at by the pre-check. */
const MAX_PRECHECK_RULES = 5_000;
/** Characters of each inline script looked at by the pre-check. */
const MAX_SCRIPT_CHARS = 50_000;

/**
 * Runs in the page. True when a narrower layout could put boxes in another order: a style rule
 * inside a width media query or a container query (or in a sheet or `@import` only for some
 * widths) sets a property that moves boxes (`order`, flex direction, grid placement, `float`,
 * positioning, `transform`, `display`, writing direction), a style sheet can't be read (cross
 * origin: assumed responsive), or an inline script reads the window size. Self-contained.
 */
export function narrowOrderPrecheck([maxRules, maxChars]: [number, number]): boolean {
  if (!(document.body?.innerText ?? '').trim()) return false;
  const moves =
    /^(order|flex-direction|flex-flow|display|float|position|top|right|bottom|left|inset|transform|translate|direction|writing-mode|grid-auto-flow|grid-template-areas|grid-area|grid-row|grid-column|grid-row-start|grid-row-end|grid-column-start|grid-column-end)$/;
  let rules = 0;
  const setsMove = (rule: CSSRule): boolean => {
    if (!(rule instanceof CSSStyleRule)) return false;
    for (let i = 0; i < rule.style.length; i++) if (moves.test(rule.style.item(i))) return true;
    return false;
  };
  const sizeDependent = (rule: CSSRule): boolean =>
    (typeof CSSContainerRule !== 'undefined' && rule instanceof CSSContainerRule) ||
    (rule instanceof CSSMediaRule && rule.media.mediaText.includes('width'));
  /** Whether a rule in `list` (inside a width condition when `inside`) moves boxes. */
  const scan = (list: CSSRuleList, inside: boolean): boolean => {
    for (const rule of Array.from(list)) {
      if (++rules > maxRules) return false;
      if (rule instanceof CSSImportRule) {
        const widthOnly = inside || rule.media.mediaText.includes('width');
        try {
          if (rule.styleSheet && scan(rule.styleSheet.cssRules, widthOnly)) return true;
        } catch {
          return true;
        }
        continue;
      }
      if (inside && setsMove(rule)) return true;
      const inner = (rule as CSSGroupingRule).cssRules;
      if (inner && scan(inner, inside || sizeDependent(rule))) return true;
    }
    return false;
  };
  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      // A cross-origin sheet can't be read: assume it is responsive.
      return true;
    }
    if (scan(list, sheet.media.mediaText.includes('width'))) return true;
  }
  for (const script of Array.from(document.scripts)) {
    if (script.src) continue;
    const text = (script.textContent ?? '').slice(0, maxChars);
    if (/matchMedia|ResizeObserver|innerWidth|clientWidth/.test(text)) return true;
  }
  return false;
}

/**
 * The step's browser half: the pre-check above, the Tab walk's 320 × 256 layout change
 * (`zoomWalkPageDeps.inMode`: resize, wait for the layout and scripts to settle, restore), and
 * engine-at's reading-order check.
 */
export const narrowReadingOrderPageDeps: NarrowReadingOrderDeps = {
  precheck: (ctx: PageContext) =>
    ctx.page.evaluate(narrowOrderPrecheck, [MAX_PRECHECK_RULES, MAX_SCRIPT_CHARS] as [
      number,
      number,
    ]),
  inNarrowLayout: (ctx, fn) => zoomWalkPageDeps.inMode(ctx, 'reflow', fn),
  read: (ctx) => readReadingOrder(ctx),
};
