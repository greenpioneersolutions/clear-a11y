import type { Page } from '@clear-a11y/browser';
import type { OverlayLayerFacts } from '../rules/escape-does-not-close.js';
import type { DialogModality } from '../rules/overlay-focus-not-contained.js';
import {
  openStep,
  type FocusPlace,
  type OverlayTrace,
  type TraceKey,
  type TraceStep,
} from './monitors/trace.js';
import { describeActive, nextFrames } from './page-scripts.js';
import { MIN_PRESS_GAP_MS } from './walker.js';

/** The open overlay of the current state, found from the trigger or from open dialog/menu markup. */
export interface OverlayInfo {
  selector: string;
  /** document.activeElement is the overlay or inside it. */
  focusInside: boolean;
  /** Selector of the element focused when the engine started. */
  activeSelector: string | null;
  /**
   * How the overlay says it is modal: `native` for a `<dialog>` opened with `showModal()`, `aria`
   * for `aria-modal="true"`, null when it doesn't.
   */
  modal: DialogModality;
  /** Keyboard-focusable elements inside (bounds the containment check). */
  focusables: number;
  /** Whether it is drawn over the page or shown in the page flow (`isOverlayLayer`). */
  layer: OverlayLayerFacts;
}

/** Runs in the page. */
function locateOverlay(triggerSelector: string | null): OverlayInfo | null {
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  const visible = (el: Element | null): el is Element => !!el && h.isVisible(el);
  let overlay: Element | null = null;
  const trigger = triggerSelector ? h.query(triggerSelector) : null;
  for (const id of (trigger?.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean)) {
    const el = document.getElementById(id);
    if (visible(el)) {
      overlay = el;
      break;
    }
  }
  if (!overlay) {
    const candidates = Array.from(
      document.querySelectorAll(
        'dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true], [role=menu], [role=listbox], [popover]',
      ),
    ).filter((el) => visible(el) && !(el.matches('[popover]') && !el.matches(':popover-open')));
    // Prefer modal dialogs, then the last one in document order (usually the most recent).
    overlay =
      candidates.filter((el) => el.matches('dialog:modal, [aria-modal=true]')).pop() ??
      candidates.pop() ??
      null;
  }
  if (!overlay) return null;
  const active = h.deepActive();
  const focusables = Array.from(
    overlay.querySelectorAll(
      'a[href], area[href], button, input, select, textarea, iframe, summary, [tabindex], [contenteditable=""], [contenteditable="true"]',
    ),
  ).filter((c) => h.isFocusable(c) && (c as HTMLElement).tabIndex >= 0).length;

  // Is it drawn over the page? Parents across shadow roots, so a box inside a component counts.
  const parentOf = (el: Element): Element | null =>
    el.parentElement ?? ((el.getRootNode() as ShadowRoot).host || null);
  const holds = (box: Element, el: Element | null): boolean => {
    for (let p: Element | null = el; p; p = parentOf(p)) if (p === box) return true;
    return false;
  };
  // The content itself and the boxes around it up to (not including) the one that also holds
  // the trigger: a popup is positioned inside a wrapper next to its button, a fixed header that
  // holds the button and an in-flow list is not a box the press opened.
  let positioned = false;
  for (let p: Element | null = overlay; p && p !== document.body; p = parentOf(p)) {
    if (trigger && holds(p, trigger)) break;
    const position = getComputedStyle(p).position;
    if (position === 'absolute' || position === 'fixed') {
      positioned = true;
      break;
    }
  }
  // Content painted under it that isn't one of its ancestors, at a few points inside its box.
  const ancestors = new Set<Element>();
  for (let p: Element | null = overlay; p; p = parentOf(p)) ancestors.add(p);
  const root = overlay.getRootNode() as Document | ShadowRoot;
  const rect = overlay.getBoundingClientRect();
  const left = Math.max(rect.left, 0);
  const right = Math.min(rect.right, window.innerWidth);
  const top = Math.max(rect.top, 0);
  const bottom = Math.min(rect.bottom, window.innerHeight);
  let coversContent = false;
  if (right - left >= 4 && bottom - top >= 4) {
    const xs = [left + 2, (left + right) / 2, right - 2];
    const ys = [top + 2, (top + bottom) / 2, bottom - 2];
    for (const x of xs) {
      for (const y of ys) {
        const stack = root.elementsFromPoint(x, y);
        const at = stack.findIndex((el) => el === overlay || overlay.contains(el));
        if (at < 0) continue;
        const under = stack
          .slice(at)
          .find((el) => !ancestors.has(el) && !overlay.contains(el) && el !== overlay);
        if (under) {
          coversContent = true;
          break;
        }
      }
      if (coversContent) break;
    }
  }
  const role = (overlay.getAttribute('role') ?? '').trim().toLowerCase();
  const layer = {
    dialog: overlay.tagName === 'DIALOG' || role === 'dialog' || role === 'alertdialog',
    modal: overlay.getAttribute('aria-modal') === 'true',
    popupRole: role === 'menu' || role === 'listbox',
    popover:
      (overlay.matches('[popover]') && overlay.matches(':popover-open')) ||
      overlay.matches('dialog:modal'),
    positioned,
    coversContent,
  };
  return {
    selector: h.deepSelector(overlay),
    focusInside: !!active && (overlay === active || overlay.contains(active)),
    activeSelector: active ? h.deepSelector(active) : null,
    modal: overlay.matches('dialog:modal')
      ? 'native'
      : overlay.getAttribute('aria-modal') === 'true'
        ? 'aria'
        : null,
    focusables,
    layer,
  };
}

export function findOverlay(page: Page, triggerSelector: string | undefined) {
  return page.evaluate(locateOverlay, triggerSelector ?? null);
}

/**
 * Pure: a new trace for an overlay the state explorer opened, starting with its `open` step from
 * what `findOverlay` read. `takesFocus` for dialog states. Such overlays are declared, not found
 * by behaviour, so the SCR26 exception never applies (`detected` and `besideTrigger` false).
 */
export function stateOverlayTrace(
  overlay: Pick<OverlayInfo, 'selector' | 'focusInside' | 'activeSelector'>,
  trigger: string | undefined,
  takesFocus: boolean,
): OverlayTrace {
  return {
    overlay: overlay.selector,
    trigger: trigger || null,
    takesFocus,
    detected: false,
    besideTrigger: false,
    steps: [openStep(overlay.focusInside, overlay.activeSelector)],
  };
}

/**
 * Pure: a new trace for a panel found by behaviour (#132), starting with its `open` step and, when
 * the probe pressed Tab from the trigger to look for the SCR26 pattern, that press and the move
 * back to the trigger (`fromTrigger`, null when it didn't look or the look failed). Such panels
 * are expected to take focus whatever the state kind.
 */
export function behaviorOverlayTrace(
  overlay: string,
  trigger: string,
  opened: { focusInside: boolean; activeSelector: string | null },
  fromTrigger: { besideTrigger: boolean; steps: TraceStep[] } | null,
): OverlayTrace {
  return {
    overlay,
    trigger,
    takesFocus: true,
    detected: true,
    besideTrigger: fromTrigger?.besideTrigger ?? false,
    steps: [openStep(opened.focusInside, opened.activeSelector), ...(fromTrigger?.steps ?? [])],
  };
}

/** Runs in the page: is the element still on the page and visible? */
export function isOpen(selector: string): boolean {
  const el = window.__clearA11y?.query(selector) ?? null;
  return !!el && !!window.__clearA11y?.isVisible(el);
}

/** Runs in the page: focus the first focusable element inside the overlay (or the overlay). */
export function focusInto(selector: string): boolean {
  const overlay = (window.__clearA11y?.query(selector) ?? null) as HTMLElement | null;
  if (!overlay) return false;
  const first = Array.from(
    overlay.querySelectorAll<HTMLElement>(
      'a[href], button, input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]',
    ),
  ).find((el) => !(el as HTMLButtonElement).disabled && window.__clearA11y?.isVisible(el));
  (first ?? overlay).focus();
  return overlay.contains(document.activeElement);
}

/** Tab presses the containment check makes at most, in each direction. */
export const MAX_CONTAIN_PRESSES = 12;

/** Where focus is relative to the overlay, and whether it is still open (read by `focusPlace`). */
export interface FocusFacts {
  /** The overlay is on the page and visible. */
  overlayOpen: boolean;
  /** `inside` the overlay, on an element `outside` it, or `none` (the browser UI or the body). */
  place: FocusPlace;
  /** The focused element (null for `none`). */
  selector: string | null;
}

/** Runs in the page: where focus is relative to the overlay, and whether it is still open. */
export function focusPlace(overlay: string): FocusFacts {
  const h = window.__clearA11y;
  const el = h?.query(overlay) ?? null;
  const active = h?.deepActive() ?? null;
  return {
    overlayOpen: !!el && !!h?.isVisible(el),
    place: !active ? 'none' : el && (el === active || el.contains(active)) ? 'inside' : 'outside',
    selector: active && h ? h.deepSelector(active) : null,
  };
}

/** Pure: the trace step for a key press, from what `focusPlace` read after it. */
export function pressStep(key: TraceKey, facts: FocusFacts): TraceStep {
  return { action: key, open: facts.overlayOpen, place: facts.place, selector: facts.selector };
}

/**
 * Moves focus to the overlay's first control, then presses `key` (Tab, or Shift+Tab) up to the
 * number of controls inside plus two (`MAX_CONTAIN_PRESSES` at most), recording where focus goes
 * after each press. Stops at the first press that puts focus outside or finds the overlay closed.
 * Returns the trace steps: the `focus` step (without a place when focus could not be put inside,
 * and then no presses), then one step per press.
 */
export async function containSteps(
  page: Page,
  overlay: string,
  focusables: number,
  key: 'Tab' | 'Shift+Tab' = 'Tab',
): Promise<TraceStep[]> {
  if (!(await page.evaluate(focusInto, overlay))) return [{ action: 'focus', target: overlay }];
  const steps: TraceStep[] = [{ action: 'focus', target: overlay, place: 'inside' }];
  const presses = Math.min(focusables + 2, MAX_CONTAIN_PRESSES);
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press(key);
    await page.waitForTimeout(MIN_PRESS_GAP_MS);
    const facts = await page.evaluate(focusPlace, overlay);
    steps.push(pressStep(key, facts));
    if (facts.place === 'outside' || !facts.overlayOpen) break;
  }
  return steps;
}

/**
 * Runs in the page: a visible control inside the overlay that looks like it closes it, and
 * whether Tab can reach it (in the Tab order, not disabled, not inside an `inert` subtree).
 */
function findCloseControl(selector: string): { selector: string; tabbable: boolean } | null {
  const overlay = window.__clearA11y?.query(selector) ?? null;
  if (!overlay) return null;
  const controls = Array.from(
    overlay.querySelectorAll<HTMLElement>(
      'button, [role=button], input[type=button], input[type=submit], a[href]',
    ),
  ).filter((el) => window.__clearA11y?.isVisible(el));
  const label = (el: HTMLElement) =>
    `${el.getAttribute('aria-label') ?? ''} ${el.innerText ?? ''} ${el.getAttribute('title') ?? ''} ${(el as HTMLInputElement).value ?? ''}`.trim();
  const close = controls.find((el) => /\b(close|dismiss|cancel|done)\b|^[×✕✖x]$/i.test(label(el)));
  const found = close ? (window.__clearA11y?.selector(close) ?? null) : null;
  if (!close || !found) return null;
  const tabbable =
    close.tabIndex >= 0 &&
    !(close as HTMLButtonElement).disabled &&
    close.getAttribute('aria-disabled') !== 'true' &&
    !close.closest('[inert]');
  return { selector: found, tabbable };
}

/** Runs in the page: is focus on the trigger (or inside it), and is the trigger still usable? */
function focusOnTrigger(triggerSelector: string): {
  triggerAvailable: boolean;
  focusOnTrigger: boolean;
} {
  const trigger = window.__clearA11y?.query(triggerSelector) ?? null;
  // The deepest focused element (a trigger inside a shadow root) and the light-DOM one (focus inside
  // a component nested in a light-DOM trigger; `contains` doesn't cross shadow roots).
  const active = [window.__clearA11y?.deepActive() ?? null, document.activeElement];
  return {
    triggerAvailable: !!trigger && !!window.__clearA11y?.isVisible(trigger),
    focusOnTrigger:
      !!trigger &&
      active.some((a) => !!a && a !== document.body && (trigger === a || trigger.contains(a))),
  };
}

export interface OverlayCloseResult {
  /** How it was finally closed, or null when neither Escape nor a close control worked. */
  closedBy: 'escape' | 'close-control' | null;
  closeControl: string | null;
  /** Tab can reach the close control (in the Tab order, not disabled or inert). */
  closeControlTabbable: boolean;
  /**
   * The trace steps of closing it: focus put inside, Escape, and (when Escape left it open and a
   * close control was found) focus put on the control and Enter. The step that closed it carries
   * the element focused afterwards (null for the body or outside the document) and, when there is
   * a trigger, whether focus is on it and whether it is still on the page and visible.
   */
  steps: TraceStep[];
}

/** What `closeOverlay` read while closing the overlay. */
export interface CloseFacts {
  overlay: string;
  /** Escape closed it. */
  escapeClosed: boolean;
  /** The close control it found and pressed Enter on, when Escape left it open. */
  closeControl: string | null;
  /** Enter on the close control closed it. */
  closedByControl: boolean;
  /** The element focused once it closed (null for the body or outside the document). */
  activeAfterClose: string | null;
  /** Read only when there is a trigger. */
  trigger: { focusOnTrigger: boolean; triggerAvailable: boolean } | null;
}

/**
 * Pure: the trace steps of closing the overlay. The engine put focus inside, pressed Escape and,
 * when Escape left it open and it found a close control, focused the control and pressed Enter.
 * The step that closed it carries what was read afterwards.
 */
export function closeSteps(f: CloseFacts): TraceStep[] {
  const after: Partial<TraceStep> = {
    selector: f.activeAfterClose,
    ...(f.trigger
      ? { onTrigger: f.trigger.focusOnTrigger, triggerAvailable: f.trigger.triggerAvailable }
      : {}),
  };
  const steps: TraceStep[] = [
    { action: 'focus', target: f.overlay },
    { action: 'Escape', open: !f.escapeClosed, ...(f.escapeClosed ? after : {}) },
  ];
  if (!f.escapeClosed && f.closeControl) {
    steps.push(
      { action: 'focus', target: f.closeControl },
      { action: 'Enter', open: !f.closedByControl, ...(f.closedByControl ? after : {}) },
    );
  }
  return steps;
}

/**
 * Closes the overlay like a keyboard user: Escape first (with focus inside the overlay), then
 * Enter on its close control. Reports where focus went afterwards.
 */
export async function closeOverlay(
  page: Page,
  overlaySelector: string,
  triggerSelector: string | undefined,
): Promise<OverlayCloseResult> {
  await page.evaluate(focusInto, overlaySelector);
  await page.keyboard.press('Escape');
  await page.evaluate(nextFrames);
  const escapeClosed = !(await page.evaluate(isOpen, overlaySelector));
  let closedBy: OverlayCloseResult['closedBy'] = escapeClosed ? 'escape' : null;
  let closeControl: string | null = null;
  let closeControlTabbable = false;
  if (!escapeClosed) {
    const found = await page.evaluate(findCloseControl, overlaySelector);
    closeControl = found?.selector ?? null;
    closeControlTabbable = found?.tabbable ?? false;
    if (closeControl) {
      await page.focus(closeControl).catch(() => undefined);
      await page.keyboard.press('Enter');
      await page.evaluate(nextFrames);
      if (!(await page.evaluate(isOpen, overlaySelector))) closedBy = 'close-control';
    }
  }
  const active = closedBy ? await page.evaluate(describeActive, null) : null;
  const trigger = triggerSelector ? await page.evaluate(focusOnTrigger, triggerSelector) : null;
  const steps = closeSteps({
    overlay: overlaySelector,
    escapeClosed,
    closeControl,
    closedByControl: closedBy === 'close-control',
    activeAfterClose: active?.selector ?? null,
    trigger,
  });
  return { closedBy, closeControl, closeControlTabbable, steps };
}
