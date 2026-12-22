import { ensureHelpers } from '@clear-a11y/browser';
import { readNavigationJumps } from '@clear-a11y/engine-at/screen-reader-nav';
import {
  MIN_REPEATED_STOPS,
  readLeadingBlock,
  toFocusStop,
  walkFocus,
} from '@clear-a11y/engine-keyboard';
import type { BlockHeadingFacts, BypassNavigationDeps } from './bypass-navigation.js';

/**
 * Runs in the page: true when it has at least `minStops` links, selects and buttons and a heading,
 * so a leading block of navigation with a heading after it is possible. Self-contained.
 */
export function bypassNavigationPrecheck(minStops: number): boolean {
  const stops = document.querySelectorAll('a[href], area[href], select, button').length;
  if (stops < minStops) return false;
  return !!document.querySelector('h1, h2, h3, h4, h5, h6, [role=heading]');
}

/**
 * Runs in the page with the helpers installed: where each landing of a navigation command sits
 * next to the leading block (`stops`, in Tab order, with its navigation `container`), and which of
 * the page's headings after the block's start sit in its menu or past it. With a real navigation
 * container (not `body`, `html` or `main`), the menu is what the container holds up to the last
 * stop of the block inside it: a page title after the menu in the same `header` is past it, and
 * so is anything outside the container after the block's start (content links the block measure
 * took in after the menu). Without one, the menu is the stretch from the block's first stop to its
 * last. Headings hidden from everyone, or with `aria-hidden`, don't count: screen readers don't
 * reach them. Self-contained.
 */
export function blockHeadingFacts([stops, container, landings]: readonly [
  string[],
  string | null,
  { selector: string; command: 'heading' | 'main' }[],
]): BlockHeadingFacts {
  const h = window.__clearA11y;
  const query = (s: string | undefined) => (s && h ? h.query(s) : null);
  const first = query(stops[0]);
  const last = query(stops[stops.length - 1]);
  const box = query(container ?? undefined);
  const bounded =
    !!box &&
    box !== document.body &&
    box !== document.documentElement &&
    !box.matches('main, [role=main]');
  /** `el` comes after `a` in document order (or inside it), and doesn't hold it. */
  const after = (a: Element | null, el: Element) =>
    !!a &&
    a !== el &&
    !el.contains(a) &&
    (a.contains(el) || !!(a.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
  /** The last stop of the block inside the container: where the menu ends. */
  const lastInBox = bounded
    ? ([...stops]
        .reverse()
        .map((s) => query(s))
        .find((el) => !!el && !!box && box.contains(el)) ?? null)
    : null;
  const pastBlock = (el: Element) =>
    bounded
      ? (!!box && !box.contains(el) && after(first, el)) || after(lastInBox, el)
      : after(last, el);
  const inMenu = (el: Element) =>
    !pastBlock(el) &&
    (el === first || after(first, el)) &&
    (!bounded || (!!box && box.contains(el)));
  const CHROME =
    'nav, aside, [role=navigation], [role=complementary], [role=search], [role=banner], [role=contentinfo]';
  const SCOPES = 'article, aside, main, nav, section, [role=main], [role=article], [role=region]';
  /** A `header` or `footer` that is the page's banner or content info, not an article's. */
  const pageLevel = (el: Element, tag: string) => {
    const e = el.closest(tag);
    return !!e && !e.parentElement?.closest(SCOPES);
  };
  const inChrome = (el: Element) =>
    !!el.closest(CHROME) || pageLevel(el, 'header') || pageLevel(el, 'footer');
  const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const reached = (el: Element) => {
    if (el.closest('[aria-hidden=true]')) return false;
    const check = (el as HTMLElement & { checkVisibility?: (o: object) => boolean })
      .checkVisibility;
    if (check) return check.call(el, { visibilityProperty: true });
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  };
  const HEADING = 'h1, h2, h3, h4, h5, h6, [role=heading]';
  const headings = Array.from(document.querySelectorAll(HEADING)).filter(
    (el) => !el.matches('[role=presentation], [role=none]') && reached(el) && after(first, el),
  );
  return {
    menuBounded: bounded,
    headingsPastBlock: headings.filter((el) => pastBlock(el)).length,
    menuHeadings: headings
      .filter((el) => inMenu(el))
      .map((el) => text(el).slice(0, 200))
      .slice(0, 10),
    landings: landings.map(({ selector, command }) => {
      const el = query(selector);
      if (!el)
        return {
          selector,
          found: false,
          pastBlock: false,
          inChrome: false,
          expectedKind: false,
          hasText: false,
        };
      return {
        selector,
        found: true,
        pastBlock: pastBlock(el),
        inChrome: inChrome(el),
        expectedKind:
          command === 'heading' ? !!el.closest(HEADING) : el.matches('main, [role=main]'),
        hasText: !!text(el) || !!el.getAttribute('aria-label'),
      };
    }),
  };
}

/** Runs in the page: the document element's shared selector. */
function documentSelector(): string {
  return window.__clearA11y?.selector(document.documentElement) ?? 'html';
}

/** The browser half of the step: engine-keyboard's walk and block, engine-at's screen reader. */
export const bypassNavigationPageDeps: BypassNavigationDeps = {
  async precheck(ctx) {
    return ctx.page.evaluate(bypassNavigationPrecheck, MIN_REPEATED_STOPS);
  },
  async readBlock(ctx, maxStops) {
    const { page } = ctx;
    await ensureHelpers(page);
    await page.mouse.move(0, 0);
    const walk = await walkFocus(page, { maxStops });
    const block = await readLeadingBlock(
      page,
      walk.stops.map((s) => s.selector),
    );
    const focusPath = walk.stops.slice(0, block.stops.length + 1).map((s) => toFocusStop(s));
    return { block, focusPath };
  },
  async jumps(ctx, headingPresses) {
    return readNavigationJumps(ctx.page, { headingPresses });
  },
  async facts(ctx, block, landings) {
    await ensureHelpers(ctx.page);
    return ctx.page.evaluate(blockHeadingFacts, [block.stops, block.container, [...landings]] as [
      string[],
      string | null,
      { selector: string; command: 'heading' | 'main' }[],
    ]);
  },
  async documentSelector(ctx) {
    return ctx.page.evaluate(documentSelector).catch(() => 'html');
  },
};
