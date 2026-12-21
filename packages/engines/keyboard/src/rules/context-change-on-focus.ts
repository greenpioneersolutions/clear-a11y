import type { RuleMeta, Tier } from '@clear-a11y/core';

export const contextChangeOnFocusRule: RuleMeta = {
  id: 'keyboard/context-change-on-focus',
  engine: 'engine-keyboard',
  wcag: ['3.2.1'],
  tier: 'likely',
  title: 'Focus causes a change of context',
  description:
    'Moving keyboard focus onto this element (just Tab, nothing activated) changes the context: the page navigates (including a single-page app route change), a new window opens, a form is submitted, a modal dialog opens, or focus is moved to another element by script. Keyboard and screen reader users explore a page by tabbing through it and are thrown somewhere they did not ask to go. Focus removed altogether (failure F55) is keyboard/focus-removed.',
  fix: 'Only change context when the user activates a control (click, Enter, Space) or submits a form. Show help inline instead of opening windows or dialogs on focus, and never move focus away from a focus handler.',
};

export type FocusContextChangeKind =
  'navigation' | 'new-window' | 'route-change' | 'form-submit' | 'modal-opened' | 'focus-moved';

/** How a same-document (history API) URL change happened. */
export type RouteChangeVia = 'push' | 'replace' | 'traverse' | 'reload';

/** A same-document URL change: `history.pushState`/`replaceState`, or Back/Forward (`popstate`). */
export interface RouteChange {
  from: string;
  to: string;
  via: RouteChangeVia;
}

/** What happened during one Tab press of the focus walk. */
export interface FocusPressInput {
  /** Elements that received focus during the press, in order (consecutive repeats removed). */
  focused: { selector: string; tiny: boolean }[];
  /** document.activeElement after the press, or null for body / outside the document. */
  finalSelector: string | null;
  /** The final element is the first focused element, inside it, or contains it (across shadow roots). */
  finalRelated: boolean;
  /**
   * The final element is inside a modal dialog that was already open and doesn't hold the first
   * focused element: a focus trap brought focus back (optional; false when absent).
   */
  finalHeldByModal?: boolean;
  /** Main-frame navigations to another document that the press started. */
  navigations: string[];
  /** `window.open()` calls made during the press. */
  windowsOpened: string[];
  /** Forms that fired a submit event during the press. */
  submitted: string[];
  /** Modal dialogs that became visible during the press. */
  modalsOpened: string[];
  /**
   * History API URL changes during the press (optional). Never reported from the press alone:
   * they are confirmed after the walk (`detectSettledChange`), because a page may also change its
   * address on a timer or while scrolling.
   */
  routeChanges?: RouteChange[];
}

export interface FocusContextChange {
  kind: FocusContextChangeKind;
  tier: Tier;
  /** Selector of the element focus landed on first (the one whose focus caused the change). */
  trigger: string;
  /** Where it went: the URL, the dialog or the element that took focus. */
  detail?: string;
  /** Seen again when the engine focused the element by itself after the walk (`detectSettledChange`). */
  confirmed?: boolean;
}

/**
 * Pure analysis for keyboard/context-change-on-focus (SC 3.2.1). Navigation and new windows are
 * certain changes of context (`violation`); a submitted form, a modal, and focus moved by script
 * are `likely` (a submit handler may only validate, and focus can be moved for reasons a human
 * should confirm). Focus delegated into a descendant (composite widgets) and hidden focus
 * sentinels (focus-trap wrap-around) are not changes of context. Focus removed altogether
 * (nothing has focus after the press: failure F55) is keyboard/focus-removed's, so it is reported
 * once, as a `violation` with all three criteria F55 fails.
 */
export function detectContextChangeOnFocus(input: FocusPressInput): FocusContextChange | null {
  const first = input.focused[0];
  if (!first) return null; // Tab left the document or went somewhere we can't see.
  const trigger = first.selector;
  const nav = input.navigations[0];
  if (nav !== undefined) return { kind: 'navigation', tier: 'violation', trigger, detail: nav };
  const win = input.windowsOpened[0];
  if (win !== undefined) return { kind: 'new-window', tier: 'violation', trigger, detail: win };
  const form = input.submitted[0];
  if (form !== undefined) return { kind: 'form-submit', tier: 'likely', trigger, detail: form };
  const modal = input.modalsOpened[0];
  if (modal !== undefined) return { kind: 'modal-opened', tier: 'likely', trigger, detail: modal };
  if (first.tiny) return null; // a visually hidden sentinel that forwards focus (focus traps)
  if (input.finalSelector === null) return null; // F55: keyboard/focus-removed reports it
  if (input.finalHeldByModal) return null; // a focus trap keeping focus in an open modal
  if (!input.finalRelated && input.finalSelector !== trigger) {
    return { kind: 'focus-moved', tier: 'likely', trigger, detail: input.finalSelector };
  }
  return null;
}

/** One sentence per kind, for the finding message. */
export function describeContextChange(change: FocusContextChange, label: string): string {
  switch (change.kind) {
    case 'navigation':
      return `Tabbing onto ${label} loads another page (${change.detail}) without the user activating anything.`;
    case 'new-window':
      return `Tabbing onto ${label} opens a new window${change.detail ? ` (${change.detail})` : ''} without the user activating anything.`;
    case 'route-change':
      return `Tabbing onto ${label} moves the page to another address (${change.detail}) through the history API, as a single-page app does when it changes route, without the user activating anything.`;
    case 'form-submit':
      return `Tabbing onto ${label} submits the form \`${change.detail}\` without the user activating anything.`;
    case 'modal-opened':
      return `Tabbing onto ${label} opens the modal dialog \`${change.detail}\` without the user activating anything.`;
    case 'focus-moved':
      return `When ${label} receives keyboard focus, a script immediately moves focus to \`${change.detail}\`.`;
  }
}

/**
 * Whether a history API URL change is a change of route (SC 3.2.1): the path or the query changed.
 * A change of only the `#hash` is in-page navigation, and a reload keeps the address. A
 * `replaceState` that only changes the query is how pages keep filters and scroll positions in
 * the address, so it counts only when the path changed. Pure.
 */
export function isRouteChange(change: RouteChange): boolean {
  if (change.via === 'reload') return false;
  let from: URL;
  let to: URL;
  try {
    from = new URL(change.from);
    to = new URL(change.to);
  } catch {
    return false;
  }
  if (from.origin !== to.origin) return false;
  const path = from.pathname !== to.pathname;
  const query = from.search !== to.search;
  if (change.via === 'replace') return path;
  return path || query;
}

/** One Tab press of the walk, as the context watch timed it (page clock, epoch milliseconds). */
export interface PressWindow {
  /** Selector of the element focus landed on first. */
  trigger: string;
  /** When the press started (the Tab keydown). */
  pressAt: number;
  /** The press changed the address through the history API (`isRouteChange`). */
  routeChanged?: boolean;
}

/**
 * A navigation, a new window or a route change made outside a focus event (a timer, a slow
 * response) or reported late (a popup), so it may belong to an earlier press.
 */
export interface LateEvent {
  kind: 'navigation' | 'new-window' | 'route-change';
  /** When it happened (epoch milliseconds). */
  at: number;
  /** How long after a press it may come and still be that press's (the settle window). */
  windowMs: number;
}

/** Clock differences between the page and the engine (popups are timed by the engine). */
const CLOCK_SLACK_MS = 25;

/**
 * Elements whose focus may have caused a change the one-tick read missed, in walk order: every
 * press that started at most `windowMs` before a late event (more than one when presses came
 * close together), plus presses that changed the route. Each is confirmed after the walk, so a
 * timer the page runs anyway is never blamed on whatever had focus. Pure.
 */
export function lateCandidates(
  presses: readonly PressWindow[],
  events: readonly LateEvent[],
): string[] {
  const out: string[] = [];
  const add = (trigger: string) => {
    if (!out.includes(trigger)) out.push(trigger);
  };
  for (const press of presses) {
    if (press.routeChanged) {
      add(press.trigger);
      continue;
    }
    const caused = events.some(
      (e) => e.at >= press.pressAt - CLOCK_SLACK_MS && e.at <= press.pressAt + e.windowMs,
    );
    if (caused) add(press.trigger);
  }
  return out;
}

/** The kinds of change that are watched for a settle window after each press. */
export type SettledKind = 'navigation' | 'new-window' | 'route-change';

/** Which settle-window kinds a log holds. Pure. */
export function settledKinds(press: FocusPressInput): Set<SettledKind> {
  const kinds = new Set<SettledKind>();
  if (press.navigations.length) kinds.add('navigation');
  if (press.windowsOpened.length) kinds.add('new-window');
  if ((press.routeChanges ?? []).some(isRouteChange)) kinds.add('route-change');
  return kinds;
}

/**
 * Pure analysis for a confirmation: after the walk the engine focused `trigger` by itself (no
 * scrolling) and watched for the settle window. A navigation or a new window is a `violation`, as
 * in the walk; a route change is `likely`, because an address change alone doesn't prove the view
 * changed (measuring that needs the visible-set diff, which waits on a decision to share it). A
 * kind the page also produced while nothing new had focus (`background`) is the page's own
 * timer, never the element's.
 */
export function detectSettledChange(
  press: FocusPressInput,
  trigger: string,
  background: ReadonlySet<SettledKind> = new Set(),
): FocusContextChange | null {
  if (press.focused[0]?.selector !== trigger) return null;
  const nav = press.navigations[0];
  if (nav !== undefined && !background.has('navigation')) {
    return { kind: 'navigation', tier: 'violation', trigger, detail: nav, confirmed: true };
  }
  const win = press.windowsOpened[0];
  if (win !== undefined && !background.has('new-window')) {
    return { kind: 'new-window', tier: 'violation', trigger, detail: win, confirmed: true };
  }
  const route = (press.routeChanges ?? []).find(isRouteChange);
  if (route && !background.has('route-change')) {
    return { kind: 'route-change', tier: 'likely', trigger, detail: route.to, confirmed: true };
  }
  return null;
}

const RANK: Record<FocusContextChangeKind, number> = {
  navigation: 0,
  'new-window': 1,
  'route-change': 2,
  'form-submit': 3,
  'modal-opened': 4,
  'focus-moved': 5,
};

/**
 * One change per element: the strongest kind (a route change that also moved focus to the new
 * view's heading is a route change), kept in the order elements first appear. Pure.
 */
export function pickPerTrigger(changes: readonly FocusContextChange[]): FocusContextChange[] {
  const best = new Map<string, FocusContextChange>();
  for (const change of changes) {
    const prev = best.get(change.trigger);
    if (!prev || RANK[change.kind] < RANK[prev.kind]) best.set(change.trigger, change);
  }
  return [...best.values()];
}
