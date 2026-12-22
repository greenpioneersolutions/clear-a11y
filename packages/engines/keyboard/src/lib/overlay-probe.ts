import { gotoAndSettle, isSameDocument, type Page, type PageContext } from '@clear-a11y/browser';
import type { FocusStop } from '@clear-a11y/core';
import { classifyClickCandidate, clickNotFocusableRule } from '../rules/click-not-focusable.js';
import {
  detectEscapeDoesNotClose,
  escapeDoesNotCloseRule,
  escapeFindingText,
  hasKeyboardCloseControl,
} from '../rules/escape-does-not-close.js';
import { detectFocusNotReturned, focusNotReturnedRule } from '../rules/focus-not-returned.js';
import {
  detectOverlayFocusNotContained,
  overlayFocusNotContainedRule,
} from '../rules/overlay-focus-not-contained.js';
import {
  detectOverlayFocusNotMoved,
  nextTabIntoOverlay,
  overlayFocusNotMovedRule,
} from '../rules/overlay-focus-not-moved.js';
import {
  isBehaviorOverlay,
  isProbeTrigger,
  OVERLAY_OPEN_WAIT_MS,
  orderTriggers,
  viewportCoverage,
  type RevealedFacts,
  type TriggerFacts,
} from './behavior-overlay.js';
import type { Draft } from './engine.js';
import { collectClickCandidates } from './listeners.js';
import type { KeyboardOptions } from './options.js';
import { closeOverlay, containSteps, isOpen } from './overlay.js';
import { focusInView, nextFrames } from './page-scripts.js';
import { pressGuard } from './press-guard.js';
import { preparePage } from './screenshot.js';
import { MIN_PRESS_GAP_MS, type WalkResult } from './walker.js';

/**
 * Overlays the page declares. The state explorer opens these as their own states, where
 * `checkOverlay` runs, so the probe leaves them alone: each overlay is found once.
 */
const DECLARED =
  'dialog, [role=dialog], [role=alertdialog], [aria-modal=true], [role=menu], [role=menubar], [role=listbox], [popover]';
/** Messages and hints, not overlays. */
const LIVE =
  '[role=status], [role=alert], [role=log], [role=tooltip], [role=marquee], [role=timer], [aria-live=polite], [aria-live=assertive]';

const WHO = 'Keyboard-only and switch users';

interface Selectors {
  declared: string;
  live: string;
}

/**
 * Runs in the page: hidden elements that could be overlays waiting to open. An element counts
 * when it isn't rendered now, its computed `position` is `fixed` (or `absolute` with no
 * positioned ancestor, so it is placed against the page, not next to a menu item), it holds text
 * or a control, and it is not, isn't inside and doesn't hold a declared overlay or a live region.
 * Returns how many there are and their ids (and their parents'), for links to `#id`.
 */
export function hiddenOverlayCandidates(sel: Selectors): { count: number; ids: string[] } {
  const h = window.__clearA11y;
  if (!h || !document.body) return { count: 0, ids: [] };
  const skip = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'LINK', 'META']);
  const pageLevel = (el: Element): boolean => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).position !== 'static') return false;
    }
    return true;
  };
  let count = 0;
  const ids: string[] = [];
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (!(el instanceof HTMLElement) || skip.has(el.tagName)) continue;
    const position = getComputedStyle(el).position;
    if (position !== 'fixed' && position !== 'absolute') continue;
    if (h.isVisible(el)) continue;
    if (position === 'absolute' && !pageLevel(el)) continue;
    if (el.matches(sel.declared) || el.closest(sel.declared) || el.querySelector(sel.declared))
      continue;
    if (el.matches(sel.live) || el.closest(sel.live)) continue;
    const content =
      (el.textContent ?? '').trim().length > 0 ||
      !!el.querySelector('a[href], button, input, select, textarea, img, video, iframe');
    if (!content) continue;
    count++;
    if (el.id) ids.push(el.id);
    if (el.parentElement?.id) ids.push(el.parentElement.id);
  }
  return { count, ids };
}

/** Runs in the page: what the probe needs to know about each Tab stop (light DOM only). */
export function triggerFacts(args: {
  selectors: string[];
  candidateIds: string[];
}): (TriggerFacts & { selector: string })[] {
  const h = window.__clearA11y;
  if (!h) return [];
  const ids = new Set(args.candidateIds);
  const out: (TriggerFacts & { selector: string })[] = [];
  for (const selector of args.selectors) {
    const el = h.query(selector);
    if (!(el instanceof HTMLElement)) continue;
    const tag = el.tagName.toLowerCase();
    const isField = el instanceof HTMLButtonElement || el instanceof HTMLInputElement;
    const href = tag === 'a' ? el.getAttribute('href') : null;
    let target = href?.startsWith('#') ? href.slice(1) : '';
    try {
      target = decodeURIComponent(target);
    } catch {
      // keep the raw fragment
    }
    const name = (
      el.getAttribute('aria-label') ||
      el.innerText ||
      el.getAttribute('title') ||
      (el instanceof HTMLInputElement ? el.value : '') ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    out.push({
      selector,
      tag,
      role: (el.getAttribute('role') ?? '').trim().toLowerCase(),
      type: isField ? (el as HTMLButtonElement | HTMLInputElement).type.toLowerCase() : '',
      href,
      inForm: isField ? !!(el as HTMLButtonElement | HTMLInputElement).form : false,
      disabled:
        (isField && (el as HTMLButtonElement | HTMLInputElement).disabled) ||
        el.getAttribute('aria-disabled') === 'true',
      expanded: el.hasAttribute('aria-expanded'),
      pressed: el.hasAttribute('aria-pressed'),
      checked: el.hasAttribute('aria-checked'),
      popovertarget: el.hasAttribute('popovertarget'),
      haspopup: (el.getAttribute('aria-haspopup') ?? '').trim().toLowerCase(),
      name,
      targetsCandidate: target !== '' && ids.has(target),
    });
  }
  return out;
}

declare global {
  interface Window {
    __ca11yOverlayBaseline?: WeakSet<Element>;
  }
}

declare global {
  interface Window {
    __ca11yOverlaySeen?: string[];
  }
}

/**
 * Runs in the page with the trigger already focused (focusing scrolls it into view, which can
 * show scroll-driven bars): remembers which positioned elements are showing, by identity and by
 * selector and size, so a node a framework re-renders unchanged doesn't count as revealed. Also
 * replaces `window.open`, so a pressed control can't open a window.
 */
export function markOverlayBaseline(): void {
  const h = window.__clearA11y;
  if (!h || !document.body) return;
  const seen = new WeakSet<Element>();
  const keys: string[] = [];
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    const position = getComputedStyle(el).position;
    if ((position === 'fixed' || position === 'absolute') && h.isVisible(el)) {
      seen.add(el);
      const r = el.getBoundingClientRect();
      keys.push(`${h.selector(el)}|${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  window.__ca11yOverlayBaseline = seen;
  window.__ca11yOverlaySeen = keys;
  window.open = () => null;
}

/** One element the press revealed, with the facts `isBehaviorOverlay` needs. */
export interface Revealed extends RevealedFacts {
  selector: string;
  focusInside: boolean;
  /** The focused element after the press (null for the body). */
  activeSelector: string | null;
  /** Keyboard-focusable elements inside (bounds the containment check). */
  focusables: number;
}

/**
 * Runs in the page after the press: positioned elements that are showing now and weren't before
 * (outermost ones only), largest first, at most five.
 */
export function revealedOverlays(args: Selectors & { trigger: string }): Revealed[] {
  const h = window.__clearA11y;
  const before = window.__ca11yOverlayBaseline;
  if (!h || !before || !document.body) return [];
  const seenKeys = new Set(window.__ca11yOverlaySeen ?? []);
  const fresh: Element[] = [];
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (before.has(el)) continue;
    const position = getComputedStyle(el).position;
    if ((position !== 'fixed' && position !== 'absolute') || !h.isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    if (seenKeys.has(`${h.selector(el)}|${Math.round(r.width)}x${Math.round(r.height)}`)) continue;
    fresh.push(el);
    // A re-render of a large part of the page is not an overlay opening: stop reading.
    if (fresh.length >= 500) break;
  }
  const freshSet = new Set(fresh);
  const roots = fresh.filter((el) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (freshSet.has(p)) return false;
    return true;
  });
  const trigger = h.query(args.trigger);
  const active = h.deepActive();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const out: Revealed[] = roots.map((el) => {
    const r = el.getBoundingClientRect();
    const left = Math.max(r.left, 0);
    const right = Math.min(r.right, viewport.width);
    const top = Math.max(r.top, 0);
    const bottom = Math.min(r.bottom, viewport.height);
    let onTop = false;
    if (right > left && bottom > top) {
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      onTop = !!hit && (hit === el || el.contains(hit));
    }
    const focusables = Array.from(
      el.querySelectorAll(
        'a[href], area[href], button, input, select, textarea, iframe, summary, [tabindex], [contenteditable=""], [contenteditable="true"]',
      ),
    ).filter((c) => h.isFocusable(c) && (c as HTMLElement).tabIndex >= 0).length;
    return {
      selector: h.selector(el),
      position: getComputedStyle(el).position,
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      viewport,
      onTop,
      hasContent:
        ((el as HTMLElement).innerText ?? '').trim().length > 0 ||
        !!el.querySelector('a[href], button, input, select, textarea, img, video, iframe'),
      declared:
        el.matches(args.declared) ||
        !!el.closest(args.declared) ||
        !!el.querySelector(args.declared),
      liveRegion: el.matches(args.live) || !!el.closest(args.live),
      containsTrigger: !!trigger && el.contains(trigger),
      focusInside: !!active && (el === active || el.contains(active)),
      activeSelector: active ? h.deepSelector(active) : null,
      focusables,
    };
  });
  const area = (r: Revealed) => r.rect.width * r.rect.height;
  return out.sort((a, b) => area(b) - area(a)).slice(0, 5);
}

/** Runs in the page: which of `selectors` are inside the overlay. */
export function insideOverlay([overlay, selectors]: readonly [string, string[]]): string[] {
  const h = window.__clearA11y;
  const el = h?.query(overlay) ?? null;
  if (!el || !h) return [];
  return selectors.filter((s) => {
    const c = h.query(s);
    return !!c && el.contains(c);
  });
}

/**
 * Runs in the page: whether focus is on the trigger, and whether the overlay sits right after it:
 * later in the page, and either the trigger's next element or inside the same container below
 * `<body>` (a lightbox appended to `<body>` is not, F85).
 */
export function overlayBesideTrigger([trigger, overlay]: readonly [string, string]): {
  onTrigger: boolean;
  besideTrigger: boolean;
} {
  const h = window.__clearA11y;
  const t = h?.query(trigger) ?? null;
  const o = h?.query(overlay) ?? null;
  if (!h || !t || !o) return { onTrigger: false, besideTrigger: false };
  const onTrigger = h.deepActive() === t;
  if (!(t.compareDocumentPosition(o) & Node.DOCUMENT_POSITION_FOLLOWING) || o.contains(t))
    return { onTrigger, besideTrigger: false };
  if (t.nextElementSibling === o) return { onTrigger, besideTrigger: true };
  let common: Element | null = t.parentElement;
  while (common && !common.contains(o)) common = common.parentElement;
  const besideTrigger = !!common && common !== document.body && common !== document.documentElement;
  return { onTrigger, besideTrigger };
}

/** Runs in the page: the focused element is the overlay or inside it. */
export function focusInOverlay(overlay: string): boolean {
  const h = window.__clearA11y;
  const o = h?.query(overlay) ?? null;
  const active = h?.deepActive() ?? null;
  return !!o && !!active && (o === active || o.contains(active));
}

/**
 * For an overlay that opened with focus left on its trigger: is it placed right after the trigger,
 * and does the next Tab land inside it (SCR26)? Presses Tab once, then puts focus back on the
 * trigger, so the checks after it start where they did. False when focus isn't on the trigger.
 */
async function tabsIntoOverlay(page: Page, trigger: string, overlay: string): Promise<boolean> {
  const place = await page.evaluate(overlayBesideTrigger, [trigger, overlay] as const);
  if (!place.onTrigger || !place.besideTrigger) return false;
  await page.keyboard.press('Tab');
  await page.waitForTimeout(MIN_PRESS_GAP_MS);
  const inside = await page.evaluate(focusInOverlay, overlay);
  await page.evaluate(focusInView, trigger);
  return nextTabIntoOverlay({ besideTrigger: place.besideTrigger, nextTabInside: inside });
}

/** Facts that every finding about one detected overlay carries. */
interface OverlayRef {
  overlay: string;
  trigger: string;
  coverage: number;
  position: string;
}

const describeOverlay = (o: OverlayRef) =>
  `this panel, which floats over the page (\`position: ${o.position}\`, ${Math.round(o.coverage * 100)}% of the screen) without a dialog role`;

const baseData = (o: OverlayRef) => ({
  overlay: o.overlay,
  trigger: o.trigger,
  detectedBy: 'behavior',
  position: o.position,
  coverage: Math.round(o.coverage * 1000) / 1000,
});

/**
 * Opens one trigger on a fresh load and, when it reveals an overlay, runs the overlay checks on
 * it. Returns the drafts and the overlay selector, or null when nothing overlay-like opened.
 */
async function probeTrigger(
  ctx: PageContext,
  base: string,
  trigger: TriggerFacts & { selector: string },
  options: KeyboardOptions,
): Promise<{ overlay: string; drafts: Draft[] } | null> {
  const { page } = ctx;
  await gotoAndSettle(page, base, ctx.config.timeoutMs);
  await preparePage(page);
  // Focus first and let the page react (scrolling the trigger into view can show bars that
  // appear on scroll, timers can show promos), then take the baseline and press.
  if (!(await page.evaluate(focusInView, trigger.selector))) return null;
  await page.waitForTimeout(OVERLAY_OPEN_WAIT_MS);
  await page.evaluate(nextFrames);
  await page.evaluate(markOverlayBaseline);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(OVERLAY_OPEN_WAIT_MS);
  await page.evaluate(nextFrames);
  if (!isSameDocument(page.url(), base)) return null;
  return checkRevealed(ctx, trigger, options);
}

/** The overlay checks on what one press revealed. */
async function checkRevealed(
  ctx: PageContext,
  t: TriggerFacts & { selector: string },
  options: KeyboardOptions,
): Promise<{ overlay: string; drafts: Draft[] } | null> {
  const { page } = ctx;
  const trigger = t.selector;
  const revealed = await page.evaluate(revealedOverlays, {
    trigger,
    declared: DECLARED,
    live: LIVE,
  });
  const found = revealed.find((r) => isBehaviorOverlay(r));
  if (!found) return null;

  const o: OverlayRef = {
    overlay: found.selector,
    trigger,
    coverage: viewportCoverage(found.rect, found.viewport),
    position: found.position,
  };
  const trail: FocusStop[] = [{ index: 0, selector: trigger, name: 'trigger' }];
  const drafts: Draft[] = [];

  // 1. Focus moved in (2.4.3), read before anything else moves focus. An overlay right after its
  // trigger that the next Tab goes into keeps a meaningful order without it (SCR26, #196).
  const nextTabInside = found.focusInside
    ? false
    : await tabsIntoOverlay(page, trigger, o.overlay).catch(() => false);
  if (
    detectOverlayFocusNotMoved({
      kind: ctx.stateMeta?.kind,
      overlayVisible: true,
      focusInside: found.focusInside,
      detected: true,
      nextTabInside,
    })
  ) {
    drafts.push({
      rule: overlayFocusNotMovedRule,
      selector: o.overlay,
      tier: 'needs-review',
      confidence: 0.6,
      message: `Pressing Enter on \`${trigger}\` opens ${describeOverlay(o)}, but keyboard focus stays on ${found.activeSelector ? `\`${found.activeSelector}\`` : 'the page body'} behind it. ${WHO} must Tab through the page to reach it, and screen reader users may not notice it opened.`,
      question:
        'This panel opened on top of the page but has no dialog role. Does it cover the page like a dialog, so focus should move into it when it opens?',
      evidence: {
        focusPath: [
          ...trail,
          { index: 1, selector: found.activeSelector ?? 'body', name: 'focus after open' },
        ],
        data: { ...baseData(o), activeAfterOpen: found.activeSelector },
      },
    });
  }

  // 2. Mouse-only controls inside the overlay, such as a close "button" that is a span (2.1.1).
  // The default state never saw them: the overlay was hidden. Skipped when the state explorer
  // clicks this trigger itself: it opens the panel as a state, where the keyboard engine's own
  // click-not-focusable check sees them.
  const clicks = explorerClicks(t)
    ? null
    : await collectClickCandidates(page, options.maxClickCandidates).catch(() => null);
  if (clicks?.candidates.length) {
    const inside = new Set(
      await page.evaluate(insideOverlay, [
        o.overlay,
        clicks.candidates.map((c) => c.selector),
      ] as const),
    );
    for (const c of clicks.candidates) {
      if (!inside.has(c.selector)) continue;
      const tier = classifyClickCandidate(c);
      if (!tier) continue;
      const listener = tier === 'likely';
      drafts.push({
        rule: clickNotFocusableRule,
        selector: c.selector,
        ...(c.name ? { name: c.name } : {}),
        tier,
        confidence: listener ? 0.8 : 0.4,
        message: `${c.name ? `"${c.name}"` : 'This element'}, inside ${describeOverlay(o)}, ${listener ? 'responds to mouse clicks but cannot be reached with Tab, and nothing focusable around it does the same thing. Keyboard-only, switch and voice control users cannot use it.' : 'shows a pointer cursor like a control but cannot be reached with Tab.'}`,
        ...(listener
          ? {}
          : {
              question:
                'Does clicking this element do something that keyboard users cannot do another way?',
            }),
        evidence: {
          html: c.html,
          focusPath: trail,
          data: {
            ...baseData(o),
            clickListener: c.hasListener,
            onclick: c.hasOnclick,
            pointerCursor: c.pointerCursor,
          },
        },
      });
    }
  }

  // 3. Focus kept inside while open (2.4.3).
  const steps = await containSteps(page, o.overlay, found.focusables);
  const escaped = detectOverlayFocusNotContained(steps);
  if (escaped) {
    drafts.push({
      rule: overlayFocusNotContainedRule,
      selector: o.overlay,
      tier: 'needs-review',
      confidence: 0.6,
      message: `While ${describeOverlay(o)} is open, Tab moves keyboard focus out of it to ${escaped.selector ? `\`${escaped.selector}\`` : 'the page'} behind it. ${WHO} lose their place under the panel, and screen reader users may read the page it covers.`,
      question:
        'Is this panel modal, meant to be dealt with before the rest of the page? If so, focus should stay inside it until it is closed.',
      evidence: {
        focusPath: [
          ...trail,
          { index: 1, selector: o.overlay, name: 'inside the panel' },
          { index: 2, selector: escaped.selector ?? 'body', name: 'focus after Tab' },
        ],
        data: { ...baseData(o), presses: escaped.index + 1, escapedTo: escaped.selector },
      },
    });
  }

  // 4. Escape, then focus return (2.1.1, 2.4.3). Only while it is still open.
  if (await page.evaluate(isOpen, o.overlay)) {
    const closed = await closeOverlay(page, o.overlay, trigger);
    if (detectEscapeDoesNotClose({ openBefore: true, openAfter: !closed.escapeClosed })) {
      const exit = {
        closeControl: closed.closeControl,
        closeControlTabbable: closed.closeControlTabbable,
        closedByControl: closed.closedBy === 'close-control',
      };
      const closeButton = hasKeyboardCloseControl(exit);
      drafts.push({
        rule: escapeDoesNotCloseRule,
        selector: o.overlay,
        tier: 'needs-review',
        confidence: closeButton ? 0.4 : 0.5,
        ...escapeFindingText(describeOverlay(o), WHO, exit),
        evidence: {
          focusPath: trail,
          data: {
            ...baseData(o),
            closeControl: closed.closeControl,
            closeControlTabbable: closed.closeControlTabbable,
            closeButton,
          },
        },
      });
    }
    if (
      detectFocusNotReturned({
        closed: closed.closedBy !== null,
        triggerAvailable: closed.triggerAvailable,
        focusOnTrigger: closed.focusOnTrigger,
      })
    ) {
      const via = closed.closedBy === 'escape' ? 'Escape' : 'its close control';
      drafts.push({
        rule: focusNotReturnedRule,
        selector:
          closed.closedBy === 'close-control' && closed.closeControl
            ? closed.closeControl
            : o.overlay,
        tier: 'needs-review',
        confidence: 0.6,
        message: `After closing ${describeOverlay(o)} with ${via}, focus lands on ${closed.activeAfterClose ? `\`${closed.activeAfterClose}\`` : 'the page body'} instead of returning to the control that opened it (\`${trigger}\`). ${WHO} and screen reader users lose their place.`,
        question: `This panel has no dialog role. Should focus go back to \`${trigger}\` when it closes, as it would for a dialog?`,
        evidence: {
          focusPath: [
            ...trail,
            {
              index: 1,
              selector: closed.activeAfterClose ?? 'body',
              name: 'focus after close',
            },
          ],
          data: {
            ...baseData(o),
            closedBy: closed.closedBy,
            activeAfterClose: closed.activeAfterClose,
          },
        },
      });
    }
  }
  return { overlay: o.overlay, drafts };
}

/** Would the state explorer click this trigger itself (engine-states `collectCandidates`)? */
function explorerClicks(t: TriggerFacts): boolean {
  return t.tag === 'button' || t.role === 'button';
}

/** Cookies and storage saved before a check presses controls that may write them. */
export interface SavedStorage {
  cookies: Awaited<ReturnType<ReturnType<Page['context']>['cookies']>>;
  local: [string, string][];
  session: [string, string][];
}

/** Runs in the page: the origin's localStorage and sessionStorage entries. */
function readStorage(): { local: [string, string][]; session: [string, string][] } {
  const entries = (s: Storage): [string, string][] => {
    const out: [string, string][] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k !== null) out.push([k, s.getItem(k) ?? '']);
    }
    return out;
  };
  try {
    return { local: entries(localStorage), session: entries(sessionStorage) };
  } catch {
    return { local: [], session: [] };
  }
}

/** Runs in the page: replaces the origin's storage with what was saved. */
function writeStorage(saved: { local: [string, string][]; session: [string, string][] }): void {
  try {
    localStorage.clear();
    for (const [k, v] of saved.local) localStorage.setItem(k, v);
    sessionStorage.clear();
    for (const [k, v] of saved.session) sessionStorage.setItem(k, v);
  } catch {
    // Storage blocked (sandboxed or opaque origin): nothing was written either.
  }
}

/** Saves the context's cookies and the origin's storage (to put back with `restoreStorage`). */
export async function saveStorage(page: Page): Promise<SavedStorage> {
  const cookies = await page.context().cookies();
  return { cookies, ...(await page.evaluate(readStorage)) };
}

/** Puts back cookies and storage saved with `saveStorage`. */
export async function restoreStorage(page: Page, saved: SavedStorage): Promise<void> {
  await page.context().clearCookies();
  if (saved.cookies.length) await page.context().addCookies(saved.cookies);
  await page.evaluate(writeStorage, { local: saved.local, session: saved.session });
}

/**
 * Overlays recognized by behaviour (#132), default state only. When the page holds a hidden
 * element that could be an overlay (`hiddenOverlayCandidates`), presses Enter on up to
 * `keyboard.maxOverlayProbes` Tab stops (default 6) that look like script-driven triggers (`isProbeTrigger`), each on
 * a fresh load, and runs the overlay checks on what opens (`isBehaviorOverlay`). While probing, a
 * route aborts every request that isn't GET or HEAD and answers navigations to another document
 * with `204`, and `window.open` does nothing, so a press can't send data, leave the page or open a
 * window. Afterwards cookies, localStorage and sessionStorage are put back as they were and the
 * page is loaded once more, so it is left as it was.
 */
export async function probeOverlays(
  ctx: PageContext,
  walk: WalkResult,
  options: KeyboardOptions,
): Promise<Draft[]> {
  const { page } = ctx;
  const gate = await page
    .evaluate(hiddenOverlayCandidates, { declared: DECLARED, live: LIVE })
    .catch(() => null);
  if (!gate || gate.count === 0) return [];
  const selectors = [
    ...new Set(
      walk.stops.filter((s) => !s.dropped && !s.selector.includes('>>>')).map((s) => s.selector),
    ),
  ];
  const facts = await page
    .evaluate(triggerFacts, { selectors, candidateIds: gate.ids })
    .catch(() => []);
  const triggers = orderTriggers(facts.filter(isProbeTrigger)).slice(0, options.maxOverlayProbes);
  if (!triggers.length) return [];
  // The address the page landed on: after a redirect it differs from the one requested.
  const base = page.url();

  const guard = pressGuard(page, base);
  const drafts: Draft[] = [];
  const seen = new Set<string>();
  const saved = await saveStorage(page).catch(() => null);
  try {
    await page.route('**/*', guard);
    for (const t of triggers) {
      if (seen.size >= gate.count) break;
      const result = await probeTrigger(ctx, base, t, options).catch((err: unknown) => {
        ctx.log.debug('overlay probe failed', { trigger: t.selector, error: String(err) });
        return null;
      });
      if (!result || seen.has(result.overlay)) continue;
      seen.add(result.overlay);
      drafts.push(...result.drafts);
    }
  } finally {
    await page.unroute('**/*', guard).catch(() => undefined);
    // Put back cookies and storage a pressed control may have written (a consent or theme
    // choice), then leave the page as it was loaded, whatever the last probe opened.
    if (saved) await restoreStorage(page, saved).catch(() => undefined);
    await gotoAndSettle(page, base, ctx.config.timeoutMs)
      .then(() => preparePage(page))
      .catch((err: unknown) =>
        ctx.log.debug('reload after overlay probe failed', { error: String(err) }),
      );
  }
  return drafts;
}
