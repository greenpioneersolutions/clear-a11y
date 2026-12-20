import {
  ensureHelpers,
  gotoAndSettle,
  isSameDocument,
  type Page,
  type PageContext,
  type PageHelpers,
} from '@clear-a11y/browser';
import { createFinding, type Finding } from '@clear-a11y/core';
import {
  detectHoverLinkUnreachable,
  hoverLinkMessage,
  hoverLinkUnreachableRule,
  keysToTry,
  type HoverKey,
  type HoverLinkFacts,
} from '../rules/hover-link-unreachable.js';
import { unsafeToPress } from './behavior-overlay.js';
import { ENGINE_NAME } from './engine.js';

/**
 * Links another engine saw appear when the pointer rested on `trigger` (engine-states'
 * `discoverHoverMenus`). The runner hands them over; this engine never imports engine-states.
 */
export interface HoverLinkMenu {
  trigger: string;
  triggerName: string;
  links: readonly { selector: string; name: string; href: string }[];
}

export interface HoverReachOptions {
  /** Wait after a key press before reading the page, in ms. Default 150. */
  settleMs?: number;
  /** Time allowed for all menus, in ms. Default: half of `timeoutMs`. */
  budgetMs?: number;
}

/** Tab presses from the trigger: enough to pass the menu's links, never a whole page walk. */
export const tabPressesFor = (links: number): number => Math.min(links + 3, 25);

interface RestFacts {
  found: boolean;
  tabbableAtRest: boolean;
  sameTargetElsewhere: boolean;
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`), with the menu closed. For each link:
 * can Tab stop on it now (rendered and in the Tab order, seen or not), and does another visible,
 * Tab-reachable link outside the menu go to the same address (not this page)?
 */
export function hoverLinksAtRest(links: string[]): RestFacts[] {
  const H = window.__clearA11y as PageHelpers;
  const tabbable = (el: Element): boolean => {
    if (!(el instanceof HTMLElement) || !el.isConnected || el.tabIndex < 0) return false;
    if ((el as HTMLButtonElement).disabled || el.closest('[inert]')) return false;
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const strip = (href: string): string => href.replace(/#.*$/, '');
  const here = strip(location.href);
  const menu = links.map((s) => H.query(s));
  const inMenu = new Set(menu.filter((e): e is Element => !!e));
  const elsewhere = new Set<string>();
  for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    if (inMenu.has(a) || !tabbable(a) || !H.isVisible(a)) continue;
    elsewhere.add(strip(a.href));
  }
  return menu.map((el) => {
    if (!el) return { found: false, tabbableAtRest: false, sameTargetElsewhere: false };
    const href = el instanceof HTMLAnchorElement ? strip(el.href) : '';
    return {
      found: true,
      tabbableAtRest: tabbable(el),
      sameTargetElsewhere: !!href && href !== here && elsewhere.has(href),
    };
  });
}

interface EntryFacts {
  /** Where keyboard users start: the trigger, the control around it, or the first control in it. */
  selector: string | null;
  /** Its visible text or `aria-label`, to keep away from "Sign out" and "Accept". */
  name: string;
  navigates: boolean;
  submits: boolean;
  html: string;
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`). The element keyboard users would
 * focus to use the trigger: the trigger itself when Tab stops on it, the link or button around
 * it, or the first control inside it that isn't one of the menu's links.
 */
export function hoverEntry(args: { trigger: string; links: string[] }): EntryFacts {
  const H = window.__clearA11y as PageHelpers;
  const el = H.query(args.trigger);
  if (!el) return { selector: null, name: '', navigates: false, submits: false, html: '' };
  const html = H.snippet(el, 300);
  const menu = new Set(args.links.map((s) => H.query(s)).filter((e): e is Element => !!e));
  const controls =
    'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]';
  const usable = (c: Element | null): c is HTMLElement =>
    c instanceof HTMLElement &&
    !menu.has(c) &&
    c.tabIndex >= 0 &&
    !(c as HTMLButtonElement).disabled &&
    !c.closest('[inert]') &&
    H.isVisible(c);
  let entry: HTMLElement | null = null;
  if (el.matches(controls) && usable(el)) entry = el as HTMLElement;
  if (!entry) {
    const around = el.parentElement?.closest(controls) ?? null;
    if (usable(around)) entry = around;
  }
  if (!entry) entry = Array.from(el.querySelectorAll(controls)).find(usable) ?? null;
  if (!entry) return { selector: null, name: '', navigates: false, submits: false, html };
  const sameDoc = (href: string): boolean => {
    try {
      const u = new URL(href, location.href);
      return (
        u.origin === location.origin &&
        u.pathname === location.pathname &&
        u.search === location.search
      );
    } catch {
      return false;
    }
  };
  const navigates =
    (entry instanceof HTMLAnchorElement || entry instanceof HTMLAreaElement) &&
    entry.hasAttribute('href') &&
    !sameDoc(entry.getAttribute('href') ?? '');
  const form = (entry as HTMLButtonElement).form ?? null;
  const submits =
    !!form &&
    ((entry instanceof HTMLButtonElement && entry.type === 'submit') ||
      (entry instanceof HTMLInputElement && (entry.type === 'submit' || entry.type === 'image')));
  const name = (entry.getAttribute('aria-label') ?? entry.innerText ?? entry.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return { selector: H.selector(entry), name, navigates, submits, html };
}

/** Runs in the page (self-contained; needs `ensureHelpers`). Moves focus to `selector`. */
export function focusEntry(selector: string): boolean {
  const H = window.__clearA11y as PageHelpers;
  (document.activeElement as HTMLElement | null)?.blur?.();
  const el = H.query(selector) as HTMLElement | null;
  if (!el) return false;
  el.focus();
  return H.deepActive() === el;
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`). Which menu link has focus (-1 for
 * none), the focused element's selector, and whether focus left the page (nothing focused).
 */
export function focusAmong(links: string[]): { index: number; active: string; lost: boolean } {
  const H = window.__clearA11y as PageHelpers;
  const active = H.deepActive();
  if (!active) return { index: -1, active: '', lost: true };
  return {
    index: links.findIndex((s) => H.query(s) === active),
    active: H.selector(active),
    lost: false,
  };
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`). For each link: visible now and in the
 * Tab order (a key press opened the menu).
 */
export function linksOpen(links: string[]): boolean[] {
  const H = window.__clearA11y as PageHelpers;
  return links.map((s) => {
    const el = H.query(s);
    return (
      el instanceof HTMLElement && el.tabIndex >= 0 && !el.closest('[inert]') && H.isVisible(el)
    );
  });
}

/** Pointer away, focus cleared and open menus asked to close, so the next try starts clean. */
async function settleClosed(page: Page, settleMs: number): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.keyboard.press('Escape');
  if (settleMs > 0) await page.waitForTimeout(settleMs);
}

/**
 * Checks from the keyboard the links a hover revealed (keyboard/hover-link-unreachable, 2.1.1).
 * For each menu, starting from the trigger: Tab, then Enter, Space, Down Arrow and Right Arrow
 * (Enter is skipped on links to other pages, Enter and Space on submit buttons), each followed
 * by Tab presses. A link counts as reached when focus lands on it, or when a key press opened
 * the menu so the link is in the Tab order. Links Tab can already stop on while the menu looks
 * closed, and links whose address another reachable link on the page also opens, are left out.
 *
 * `ctx.page` must be a fresh load of the page in its default state; it is reloaded between
 * menus after keys other than Tab, and whenever a key press left the page. While it runs, as in
 * the overlay probe, requests other than GET and HEAD are aborted, navigations to another
 * document get an empty `204` and `window.open` does nothing, and Enter and Space are never
 * pressed on controls with destructive or setting names, so a press can't change anything.
 */
export async function checkHoverLinks(
  ctx: PageContext,
  menus: readonly HoverLinkMenu[],
  options: HoverReachOptions = {},
): Promise<Finding[]> {
  const { page } = ctx;
  const settleMs = options.settleMs ?? 150;
  const deadline = Date.now() + (options.budgetMs ?? Math.floor(ctx.config.timeoutMs * 0.5));
  const url = page.url();
  const findings: Finding[] = [];
  const guard = pressGuard(page, url);
  await page.route('**/*', guard);
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.evaluate(() => {
    window.open = () => null;
  });
  try {
    await checkMenus(ctx, menus, { settleMs, deadline, url, findings });
  } finally {
    await page.unroute('**/*', guard).catch(() => undefined);
  }
  return findings;
}

/** Aborts requests other than GET and HEAD and answers navigations away with `204`. */
function pressGuard(page: Page, base: string): Parameters<Page['route']>[1] {
  return async (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      await route.abort('blockedbyclient').catch(() => undefined);
      return;
    }
    let mainFrame = false;
    try {
      mainFrame = req.frame() === page.mainFrame();
    } catch {
      // Service worker requests have no frame.
    }
    if (req.isNavigationRequest() && mainFrame && !isSameDocument(req.url(), base)) {
      await route.fulfill({ status: 204, body: '' }).catch(() => undefined);
      return;
    }
    await route.fallback().catch(() => undefined);
  };
}

async function checkMenus(
  ctx: PageContext,
  menus: readonly HoverLinkMenu[],
  run: { settleMs: number; deadline: number; url: string; findings: Finding[] },
): Promise<void> {
  const { page } = ctx;
  const { settleMs, deadline, url, findings } = run;
  let dirty = false;
  for (const menu of menus) {
    if (Date.now() > deadline) {
      ctx.reportIncomplete?.('time-budget', { ruleId: hoverLinkUnreachableRule.id });
      break;
    }
    if (dirty || !isSameDocument(page.url(), url)) {
      await gotoAndSettle(page, url, ctx.config.timeoutMs);
      dirty = false;
    }
    await ensureHelpers(page);
    await settleClosed(page, settleMs);
    const selectors = menu.links.map((l) => l.selector);
    const rest = await page.evaluate(hoverLinksAtRest, selectors);
    const facts: HoverLinkFacts[] = menu.links
      .map((l, i) => ({ link: l, at: rest[i] }))
      .filter(({ at }) => at?.found)
      .map(({ link, at }) => ({
        ...link,
        tabbableAtRest: at?.tabbableAtRest ?? false,
        reached: false,
        sameTargetElsewhere: at?.sameTargetElsewhere ?? false,
      }));
    if (!detectHoverLinkUnreachable(facts).length) continue;

    const factSelectors = facts.map((f) => f.selector);
    const entry = await page.evaluate(hoverEntry, {
      trigger: menu.trigger,
      links: factSelectors,
    });
    const keys: HoverKey[] = entry.selector
      ? keysToTry({ ...entry, unsafe: unsafeToPress(entry.name) })
      : [];
    const tabPath: string[] = [];
    const tried: HoverKey[] = [];
    const pending = () => detectHoverLinkUnreachable(facts).length > 0;
    const markFocus = async (path?: string[]): Promise<boolean> => {
      const f = await page.evaluate(focusAmong, factSelectors);
      const hit = facts[f.index];
      if (hit) hit.reached = true;
      if (path && f.active) path.push(f.active);
      return !f.lost;
    };
    const walkTabs = async (path?: string[]) => {
      for (let i = 0; i < tabPressesFor(facts.length) && pending(); i++) {
        await page.keyboard.press('Tab');
        if (!(await markFocus(path))) break;
      }
    };
    let outOfTime = false;
    for (const key of keys) {
      if (!pending() || !entry.selector) break;
      // Out of time between keys: the links not reached yet are unproven, not unreachable.
      if (Date.now() > deadline) {
        outOfTime = true;
        break;
      }
      if (key !== 'Tab') await settleClosed(page, settleMs);
      if (!(await page.evaluate(focusEntry, entry.selector))) break;
      tried.push(key);
      if (key === 'Tab') {
        tabPath.push(entry.selector);
        await walkTabs(tabPath);
        continue;
      }
      dirty = true;
      const before = await page.evaluate(linksOpen, factSelectors);
      await page.keyboard.press(key);
      if (settleMs > 0) await page.waitForTimeout(settleMs);
      if (!isSameDocument(page.url(), url)) {
        await gotoAndSettle(page, url, ctx.config.timeoutMs);
        await ensureHelpers(page);
        continue;
      }
      await markFocus();
      const after = await page.evaluate(linksOpen, factSelectors);
      after.forEach((open, i) => {
        const f = facts[i];
        if (f && open && !before[i]) f.reached = true;
      });
      await walkTabs();
    }

    if (outOfTime && pending()) {
      ctx.reportIncomplete?.('time-budget', { ruleId: hoverLinkUnreachableRule.id });
      break;
    }
    const unreachable = detectHoverLinkUnreachable(facts);
    // Focus couldn't be put on the entry point: nothing was tried, so nothing is proven.
    if (!unreachable.length || (entry.selector && !tried.length)) continue;
    findings.push(
      createFinding({
        ruleId: hoverLinkUnreachableRule.id,
        wcag: hoverLinkUnreachableRule.wcag,
        tier: hoverLinkUnreachableRule.tier,
        confidence: 0.8,
        engine: ENGINE_NAME,
        page: { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
        target: {
          selector: menu.trigger,
          ...(menu.triggerName ? { name: menu.triggerName } : {}),
        },
        message: hoverLinkMessage({
          trigger: menu.trigger,
          triggerName: menu.triggerName,
          unreachable,
          total: facts.length,
          keys: tried,
          hasEntry: !!entry.selector,
        }),
        fix: hoverLinkUnreachableRule.fix,
        evidence: {
          ...(entry.html ? { html: entry.html } : {}),
          data: {
            trigger: menu.trigger,
            entry: entry.selector,
            keysTried: tried,
            unreachable: unreachable.map(({ selector, name, href }) => ({ selector, name, href })),
            // Where Tab went from the entry point (the entry first).
            tabPath,
          },
        },
      }),
    );
  }
}
