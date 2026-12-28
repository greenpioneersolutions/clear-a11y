import type { Page } from '@clear-a11y/browser';
import { MAX_REACH_PRESSES, type ReachStep } from '../rules/focus-order-opened-content.js';
import { MIN_PRESS_GAP_MS } from './walker.js';

/** What the F85 check needs to know about the content a state opened (read in the page). */
export interface OpenedContent {
  /** Selectors of the opened content's roots that are showing. */
  roots: string[];
  /** Keyboard-focusable elements inside them (tabIndex 0 or more, visible, enabled). */
  focusables: number;
  /** Focus is already in the content: the page moved it there when it opened. */
  focusInside: boolean;
}

/**
 * Runs in the page: the content the state opened. Only a control that says it opens something
 * counts (`aria-expanded="true"`, `aria-controls`, `aria-haspopup` or `popovertarget`): content
 * that appeared for another reason (a bar shown on scroll, a toast) was not opened by it. The
 * content is what the control names (`aria-controls`, `popovertarget`) when that is showing, else
 * the state explorer's revealed roots. Live regions (toasts, status messages) are left out. Null
 * when nothing is left, or when the trigger is part of the content (a `<details>` whose summary
 * opens it: the content follows the trigger by design).
 */
export function openedContent(args: { trigger: string; content: string[] }): OpenedContent | null {
  const h = window.__clearA11y;
  if (!h) return null;
  const trigger = h.query(args.trigger);
  if (!trigger || !h.isVisible(trigger)) return null;
  const haspopup = (trigger.getAttribute('aria-haspopup') ?? '').trim().toLowerCase();
  const declares =
    trigger.getAttribute('aria-expanded') === 'true' ||
    trigger.hasAttribute('aria-controls') ||
    trigger.hasAttribute('popovertarget') ||
    (haspopup !== '' && haspopup !== 'false');
  if (!declares) return null;
  const live =
    '[role=status], [role=alert], [role=log], [role=marquee], [role=timer], [role=tooltip], [aria-live=polite], [aria-live=assertive]';
  const showing = (el: Element | null): el is Element =>
    !!el && h.isVisible(el) && !el.matches(live);
  const named = [
    ...(trigger.getAttribute('aria-controls') ?? '').split(/\s+/),
    trigger.getAttribute('popovertarget') ?? '',
  ]
    .filter(Boolean)
    .map((id): Element | null => document.getElementById(id))
    .filter(showing);
  let roots = named.length ? named : args.content.map((s) => h.query(s)).filter(showing);
  // Outermost roots only, without the trigger or anything that holds it.
  roots = roots.filter((r, i) => !roots.some((o, j) => j !== i && o !== r && o.contains(r)));
  if (!roots.length || roots.some((r) => r === trigger || r.contains(trigger))) return null;
  let focusables = 0;
  for (const root of roots) {
    const all = [root, ...Array.from(root.querySelectorAll('*'))];
    for (const el of all) {
      if (!(el instanceof HTMLElement) || el.tabIndex < 0) continue;
      if ((el as HTMLButtonElement).disabled || !h.isFocusable(el) || !h.isVisible(el)) continue;
      focusables++;
    }
  }
  const active = h.deepActive();
  return {
    roots: roots.map((r) => h.deepSelector(r)),
    focusables,
    focusInside: !!active && roots.some((r) => r === active || r.contains(active)),
  };
}

/** Runs in the page: where focus is relative to the opened content, and whether it still shows. */
export function reachPlace(roots: string[]): ReachStep {
  const h = window.__clearA11y;
  const els = roots.map((s) => h?.query(s) ?? null).filter((e): e is Element => !!e);
  const active = h?.deepActive() ?? null;
  const open = els.some((e) => !!h?.isVisible(e));
  if (!active || !h) return { place: 'none', selector: null, open };
  // Light-DOM containment, and across shadow roots through their hosts.
  const holds = (root: Element, el: Element): boolean => {
    for (let n: Element | null = el; n;) {
      if (n === root) return true;
      n = n.parentElement ?? ((n.getRootNode() as ShadowRoot).host || null);
    }
    return false;
  };
  return {
    place: els.some((r) => holds(r, active)) ? 'inside' : 'outside',
    selector: h.deepSelector(active),
    open,
  };
}

/** Runs in the page: focus the trigger, as if Tab or a click had left it there. */
export function focusTrigger(selector: string): boolean {
  const h = window.__clearA11y;
  const el = (h?.query(selector) ?? null) as HTMLElement | null;
  if (!el) return false;
  if (h?.deepActive() !== el) el.focus({ preventScroll: true });
  return h?.deepActive() === el;
}

/**
 * From the trigger, presses Tab up to `MAX_REACH_PRESSES` times and records where focus goes,
 * stopping at the first press that puts focus in the content, out of the document, or finds the
 * content closed. Empty when the trigger could not take focus. Presses are `MIN_PRESS_GAP_MS`
 * apart, so a focus guard that forwards focus into a portal has done so before the read.
 */
export async function reachSteps(
  page: Page,
  trigger: string,
  roots: string[],
): Promise<ReachStep[]> {
  if (!(await page.evaluate(focusTrigger, trigger))) return [];
  const steps: ReachStep[] = [];
  for (let i = 0; i < MAX_REACH_PRESSES; i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(MIN_PRESS_GAP_MS);
    const step = await page.evaluate(reachPlace, roots);
    steps.push(step);
    if (step.place !== 'outside' || !step.open) break;
  }
  return steps;
}

/**
 * Runs in the page: every selector in `members` is inside one of the showing `roots` (the content
 * the state opened). False when either list is empty or a member is missing.
 */
export function allInsideContent(args: { members: string[]; roots: string[] }): boolean {
  const h = window.__clearA11y;
  if (!h || !args.members.length) return false;
  const roots = args.roots
    .map((s) => h.query(s))
    .filter((r): r is Element => !!r && h.isVisible(r));
  if (!roots.length) return false;
  return args.members.every((s) => {
    const el = h.query(s);
    return !!el && roots.some((r) => r === el || r.contains(el));
  });
}

/** Runs in the page: whether any of the elements is still showing. */
export function anyShowing(selectors: string[]): boolean {
  const h = window.__clearA11y;
  if (!h) return true;
  return selectors.some((s) => {
    const el = h.query(s);
    return !!el && h.isVisible(el);
  });
}

/** What the engine read about the first Tab loop of a state's walk (`loopHeldByOpenedContent`). */
export interface OpenedContentLoop {
  /** Every loop member was inside the content the state opened, read before the trap check. */
  inContent: boolean;
  /** The trap check's Escape press let Tab leave the loop. */
  escapedAfterEscape: boolean;
  /** A loop member still showed after the trap check. */
  showingAfter: boolean;
}

/**
 * In a state a control opened, a Tab loop that sits in the content the state opened, and that
 * Escape closed, is that content keeping focus inside on purpose, like a modal dialog: the page
 * behind it is walked in its default state, so the walk ends at the loop with no gap (#196).
 * Pure; exported for tests.
 */
export function loopHeldByOpenedContent(loop: OpenedContentLoop): boolean {
  return loop.inContent && loop.escapedAfterEscape && !loop.showingAfter;
}
