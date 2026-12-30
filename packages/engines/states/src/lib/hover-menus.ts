import {
  deadlineIn,
  ensureHelpers,
  findHoverTriggers,
  isSameDocument,
  pastDeadline,
  reloadPageView,
  type HoverTrigger,
  type Page,
  type PageContext,
  type PageHelpers,
} from '@clear-a11y/browser';
import { reload, snapshot } from './actions.js';
import { resolveStatesOptions, type StatesOptionsInput } from './options.js';
import { visibleSetDiff } from './visible-set-diff.js';

/** A link that became visible when the pointer rested on a trigger. */
export interface HoverMenuLink {
  selector: string;
  /** Visible text or `aria-label` (at most 80 characters). */
  name: string;
  /** Resolved `href`. */
  href: string;
}

/** Links a trigger shows on hover: a fly-out submenu, or actions shown over a card. */
export interface HoverMenu {
  /** Selector of the hovered element (often a navigation `li`). */
  trigger: string;
  triggerName: string;
  source: HoverTrigger['source'];
  links: HoverMenuLink[];
}

export interface HoverMenuOptions extends Omit<StatesOptionsInput, 'budgetMs'> {
  /** Most triggers hovered per page and viewport (a sampling cap). Default 8. */
  maxTriggers?: number;
  /** Most links kept per menu. Default 20. */
  maxLinks?: number;
  /** Time allowed for hovering, in ms. Default: 30% of `timeoutMs`. */
  budgetMs?: number;
}

export interface HoverMenuDiscovery {
  menus: HoverMenu[];
  /** Triggers found (at most `maxTriggers`). */
  triggers: number;
  /** The time budget ran out before every trigger was hovered. */
  cut: boolean;
  /**
   * On a recorded flow's step, a hover left the page and no replay was left to bring the step back
   * (ADR 0035, Amendment 2): the triggers after it weren't hovered.
   */
  capped?: boolean;
}

/**
 * The menu one trigger revealed, or undefined when hovering showed no links. Links are kept once,
 * in the order they appeared, at most `maxLinks`. Pure.
 */
export function hoverMenuOf(
  trigger: HoverTrigger,
  links: readonly HoverMenuLink[],
  maxLinks = 20,
): HoverMenu | undefined {
  const seen = new Set<string>();
  const kept: HoverMenuLink[] = [];
  for (const link of links) {
    if (seen.has(link.selector) || kept.length >= maxLinks) continue;
    seen.add(link.selector);
    kept.push(link);
  }
  if (!kept.length) return undefined;
  return {
    trigger: trigger.selector,
    triggerName: trigger.name,
    source: trigger.source,
    links: kept,
  };
}

/** Drops menus that show the same links as an earlier one (a list item and its link both reveal it). Pure. */
export function uniqueMenus(menus: readonly HoverMenu[]): HoverMenu[] {
  const seen = new Set<string>();
  return menus.filter((m) => {
    const key = m.links
      .map((l) => l.selector)
      .sort()
      .join('\u0000');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers` and a `pageSnapshot` first). The links
 * among the snapshot keys that are visible now.
 */
export function visibleLinksAmong(keys: number[]): HoverMenuLink[] {
  const S = window.__clearA11yStates;
  const H = window.__clearA11y as PageHelpers;
  const out: HoverMenuLink[] = [];
  for (const k of keys) {
    const el = S?.els.get(k);
    if (!(el instanceof HTMLAnchorElement) || !el.hasAttribute('href') || !el.isConnected) continue;
    if (!H.isVisible(el)) continue;
    const name = (el.getAttribute('aria-label') ?? el.innerText ?? el.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    out.push({ selector: H.selector(el), name, href: el.href });
  }
  return out;
}

/** The triggers hover discovery uses: stylesheet `:hover` reveals and navigation fly-outs. */
const MENU_TRIGGERS = { sources: ['css', 'nested-list'], events: ['hover'] } as const;

/**
 * Whether the page in `ctx` has any trigger `discoverHoverMenus` would hover. Reads the page only
 * (stylesheet rules and two DOM queries; no pointer, focus or reload), so the runner can ask it
 * on the page it already loaded and skip opening a fresh page for the hover check when the
 * answer is no, as it is on most pages.
 */
export async function hasHoverMenuTriggers(ctx: PageContext): Promise<boolean> {
  const opts = resolveStatesOptions(ctx.config, {});
  if (opts.viewports && !opts.viewports.includes(ctx.viewport.name)) return false;
  return (await findHoverTriggers(ctx.page, { ...MENU_TRIGGERS, max: 1 })).length > 0;
}

async function rest(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
}

/**
 * Hovers each hover trigger of the page in `ctx` (stylesheet `:hover` rules that reveal
 * something, and navigation list items with a hidden nested list of links) and records the links
 * that appear. Only the pointer moves: nothing is clicked, focused or submitted. Used by the
 * runner to hand engine-keyboard the links it must reach from the keyboard (2.1.1).
 *
 * Leaves the pointer on the page's top-left corner. The page may be reloaded if a hover
 * navigated away. `cut` says the time budget left triggers unhovered; the caller decides how to
 * report it (ADR 0026).
 */
export async function discoverHoverMenus(
  ctx: PageContext,
  overrides: HoverMenuOptions = {},
): Promise<HoverMenuDiscovery> {
  const { maxTriggers = 8, maxLinks = 20, budgetMs, ...statesOverrides } = overrides;
  const opts = resolveStatesOptions(ctx.config, statesOverrides);
  if (opts.viewports && !opts.viewports.includes(ctx.viewport.name)) {
    return { menus: [], triggers: 0, cut: false };
  }
  let page = ctx.page;
  const url = page.url();
  // Waiting for a replay of a flow step isn't the hover's own time (ADR 0035, Amendment 2).
  const deadline = deadlineIn(ctx, budgetMs ?? Math.floor(ctx.config.timeoutMs * 0.3));
  let cut = false;
  let capped = false;
  const triggers = await findHoverTriggers(page, { ...MENU_TRIGGERS, max: maxTriggers });
  const menus: HoverMenu[] = [];
  for (const trigger of triggers) {
    if (pastDeadline(ctx, deadline)) {
      cut = true;
      break;
    }
    try {
      await rest(page);
      if (opts.settleMs > 0) await page.waitForTimeout(opts.settleMs);
      const before = await snapshot(page, opts.maxElements);
      await page.locator(trigger.selector).first().hover({ timeout: opts.candidateTimeoutMs });
      if (opts.settleMs > 0) await page.waitForTimeout(opts.settleMs);
      if (!isSameDocument(page.url(), url)) {
        // The hover left the page. On a flow step, the step comes back only by a replay.
        const fresh = await backToPage(ctx, page, url);
        if (!fresh) {
          capped = true;
          break;
        }
        page = fresh;
        continue;
      }
      const after = await snapshot(page, opts.maxElements);
      const { added } = visibleSetDiff(before.visible, after.visible);
      if (!added.length) continue;
      await ensureHelpers(page);
      const menu = hoverMenuOf(trigger, await page.evaluate(visibleLinksAmong, added), maxLinks);
      if (menu) menus.push(menu);
    } catch (err) {
      ctx.log.debug('states: hover trigger skipped', {
        url,
        trigger: trigger.selector,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
  await rest(page).catch(() => undefined);
  return {
    menus: uniqueMenus(menus),
    triggers: triggers.length,
    cut,
    ...(capped ? { capped } : {}),
  };
}

/**
 * The page back at `url` after a hover left it: loaded again on an ordinary page, a replay on a
 * recorded flow's step (`reloadPageView`, which also makes it `ctx.page`). Undefined when the
 * step has no replay left.
 */
async function backToPage(ctx: PageContext, page: Page, url: string): Promise<Page | undefined> {
  if (!ctx.flowStep) {
    await reload(page, url, ctx.config.timeoutMs);
    return page;
  }
  const fresh = await reloadPageView(ctx);
  if (fresh) await ensureHelpers(fresh);
  return fresh;
}
