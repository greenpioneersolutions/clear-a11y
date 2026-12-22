/**
 * Functions that run inside the page via `page.evaluate` for states/focus-lost-after-change. Each
 * one is self-contained: no imports and no references to module scope. They expect
 * `ensureHelpers(page)` to have run.
 */
import type { PageHelpers } from '@clear-a11y/browser';

declare global {
  interface Window {
    /** The control `armFocusProbe` focused, and how many dialogs were open then. */
    __clearA11yFocusProbe?: { control: Element; dialogs: number };
  }
}

/** What the page reports after the press (see `FocusAfterChange`; the URL is read outside). */
export interface FocusAfterRaw {
  controlConnected: boolean;
  controlShown: boolean;
  focus: 'body' | 'control' | 'other';
  focusConnected: boolean;
  focusShown: boolean;
  /** Selector of the focused element when it is another one in the document, else ''. */
  focusSelector: string;
  dialogOpened: boolean;
}

/** What `armFocusProbe` found before the press. */
export interface FocusArmed {
  /** Focus landed on the control. */
  focused: boolean;
  /**
   * The control is inside a dialog (`dialog`, `role="dialog"`/`"alertdialog"`, `aria-modal`) or a
   * fixed-position box (a cookie banner, a toast, a chat window): an overlay already on the page.
   */
  inOverlay: boolean;
}

/**
 * Focuses the control `selector` names and remembers it, so the same node can be checked after the
 * press even when a selector would now find a copy rendered again.
 */
export function armFocusProbe(selector: string): FocusArmed {
  const H = window.__clearA11y as PageHelpers;
  window.__clearA11yFocusProbe = undefined;
  const el = H.query(selector);
  if (!(el instanceof HTMLElement)) return { focused: false, inOverlay: false };
  let inOverlay = Boolean(
    el.closest('dialog, [role=dialog], [role=alertdialog], [aria-modal=true]'),
  );
  for (let n: Element | null = el; n && !inOverlay; n = n.parentElement) {
    if (getComputedStyle(n).position === 'fixed') inOverlay = true;
  }
  el.focus();
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (active !== el) return { focused: false, inOverlay };
  const dialogs = Array.from(
    document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]'),
  ).filter((d) => H.isVisible(d)).length;
  window.__clearA11yFocusProbe = { control: el, dialogs };
  return { focused: true, inOverlay };
}

/** Where focus is after the press, and whether the pressed control is still on the page. */
export function readFocusAfter(): FocusAfterRaw | null {
  const H = window.__clearA11y as PageHelpers | undefined;
  const probe = window.__clearA11yFocusProbe;
  if (!H || !probe) return null;
  const control = probe.control;
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  const onBody = !active || active === document.body || active === document.documentElement;
  const dialogs = Array.from(
    document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]'),
  ).filter((d) => H.isVisible(d)).length;
  const focusConnected = onBody || Boolean(active?.isConnected);
  return {
    controlConnected: control.isConnected,
    controlShown: control.isConnected && H.isVisible(control),
    focus: onBody ? 'body' : active === control ? 'control' : 'other',
    focusConnected,
    focusShown: onBody || (focusConnected && active !== null && H.isVisible(active)),
    focusSelector:
      !onBody && active && active !== control && focusConnected ? H.selector(active) : '',
    dialogOpened: dialogs > probe.dialogs,
  };
}
