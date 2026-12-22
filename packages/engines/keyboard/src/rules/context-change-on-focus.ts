import type { RuleMeta, Tier } from '@clear-a11y/core';
import { newTexts, visibleSetDiff, type Snapshot, type VisibleEntry } from '@clear-a11y/browser';

export const contextChangeOnFocusRule: RuleMeta = {
  id: 'keyboard/context-change-on-focus',
  engine: 'engine-keyboard',
  wcag: ['3.2.1'],
  tier: 'likely',
  title: 'Focus causes a change of context',
  description:
    'Moving keyboard focus onto this element (just Tab, nothing activated) changes the context: the page navigates (including a single-page app route change), a new window opens, a form is submitted, a modal dialog opens, focus is moved to another element by script, or most of the page is replaced. Keyboard and screen reader users explore a page by tabbing through it and are thrown somewhere they did not ask to go. Focus removed altogether (failure F55) is keyboard/focus-removed.',
  fix: 'Only change context when the user activates a control (click, Enter, Space) or submits a form. Show help inline instead of opening windows or dialogs on focus, and never move focus away from a focus handler.',
};

export type FocusContextChangeKind =
  | 'navigation'
  | 'new-window'
  | 'route-change'
  | 'form-submit'
  | 'modal-opened'
  | 'focus-moved'
  | 'content-replaced';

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
  /**
   * What became visible or went away during the press (optional): measured only when the press
   * changed many elements or the route (`measureViewChange`).
   */
  view?: ViewChange;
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
  /** What the press changed on screen, when it was measured (evidence). */
  view?: ViewChange;
}

/**
 * Two visibility snapshots around one Tab press (from the Tab keydown to the read one tick later),
 * plus the keys of the elements that belong to the element focus landed on: the element itself,
 * the elements it names in `aria-controls`, and every tab panel when it is a tab. Content shown
 * or swapped there is the element's own content (a tab panel shown on focus), not the page
 * rearranged around it.
 */
export interface ViewObservation {
  before: Snapshot;
  after: Snapshot;
  owned: number[];
}

/** What a press changed on screen. Counts leave out the focused element's own content. */
export interface ViewChange {
  /** Visible elements before the press. */
  visibleBefore: number;
  /** Visible elements that went away, outside the focused element's own content. */
  removed: number;
  /** Visible elements that appeared, outside the focused element's own content. */
  added: number;
  /** Anything visible changed at all, own content included: an element or a text. */
  anyChange: boolean;
  /** Up to `MAX_VIEW_TEXTS` texts that went away (outside own content), for the evidence. */
  textsGone: string[];
  /** Up to `MAX_VIEW_TEXTS` texts that appeared (outside own content), for the evidence. */
  textsNew: string[];
}

/** A page has to show this many elements before "most of it was replaced" means anything. */
export const MIN_VISIBLE_FOR_REPLACED = 20;
/** Share of the visible elements that has to go away (as for 3.2.2 in engine-states). */
export const REPLACED_SHARE = 0.6;
const MAX_VIEW_TEXTS = 3;
const MAX_TEXT_LENGTH = 80;
/** Parent links followed before giving up (a cycle can't happen, but the data is the page's). */
const MAX_DEPTH = 256;

/** Whether `key` is an owned element or inside one, following the snapshot's parent links. */
function ownedBy(entries: readonly VisibleEntry[], owned: ReadonlySet<number>) {
  const parent = new Map(entries.map(([k, p]) => [k, p] as const));
  return (key: number): boolean => {
    let k: number | undefined = key;
    for (let depth = 0; k !== undefined && k !== 0 && depth < MAX_DEPTH; depth++) {
      if (owned.has(k)) return true;
      k = parent.get(k);
    }
    return false;
  };
}

const short = (text: string): string => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > MAX_TEXT_LENGTH ? `${t.slice(0, MAX_TEXT_LENGTH - 1)}…` : t;
};

/**
 * Compares the snapshots around a press with the shared visible-set diff (`visibleSetDiff`,
 * `@clear-a11y/browser`). Elements inside what the focused element owns are left out of the
 * counts and the texts. Pure.
 */
export function measureViewChange(obs: ViewObservation): ViewChange {
  const owned = new Set(obs.owned);
  const ownedBefore = ownedBy(obs.before.visible, owned);
  const ownedAfter = ownedBy(obs.after.visible, owned);
  const diff = visibleSetDiff(obs.before.visible, obs.after.visible);
  const gone = newTexts(obs.after.texts, obs.before.texts);
  const fresh = newTexts(obs.before.texts, obs.after.texts);
  return {
    visibleBefore: obs.before.visible.length,
    removed: diff.removed.filter((k) => !ownedBefore(k)).length,
    added: diff.added.filter((k) => !ownedAfter(k)).length,
    anyChange: diff.removed.length > 0 || diff.added.length > 0 || gone.length + fresh.length > 0,
    textsGone: gone
      .filter(([k]) => !ownedBefore(k))
      .slice(0, MAX_VIEW_TEXTS)
      .map(([, t]) => short(t)),
    textsNew: fresh
      .filter(([k]) => !ownedAfter(k))
      .slice(0, MAX_VIEW_TEXTS)
      .map(([, t]) => short(t)),
  };
}

/**
 * Whether a press "significantly rearranged the page" (Understanding 3.2.1): on a page with at
 * least `MIN_VISIBLE_FOR_REPLACED` visible elements, at least `REPLACED_SHARE` of them went away,
 * outside the focused element's own content. A hint, a dropdown or a tooltip shown on focus only
 * adds elements, and a tab panel shown on focus is the tab's own content. Pure.
 */
export function isRearranged(view: ViewChange): boolean {
  return (
    view.visibleBefore >= MIN_VISIBLE_FOR_REPLACED &&
    view.removed / view.visibleBefore >= REPLACED_SHARE
  );
}

/** What a route change did to the view: replaced most of it, changed some of it, or nothing. Pure. */
export type ViewVerdict = 'replaced' | 'changed' | 'unchanged';

export function viewVerdict(view: ViewChange): ViewVerdict {
  if (isRearranged(view)) return 'replaced';
  return view.anyChange ? 'changed' : 'unchanged';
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
  // Most of the page replaced (Understanding 3.2.1: "significantly re-arranging the page"). A
  // person decides whether it is a change of context or content that belongs with the element,
  // so it is a question. Route changes are confirmed after the walk and take precedence there.
  if (input.view && isRearranged(input.view)) {
    return { kind: 'content-replaced', tier: 'needs-review', trigger, view: input.view };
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
    case 'content-replaced': {
      const v = change.view;
      const counts = v ? ` (${v.removed} of ${v.visibleBefore} visible elements went away)` : '';
      return `Tabbing onto ${label} replaces most of what is on the page${counts} without the user activating anything.`;
    }
  }
}

/**
 * The yes/no a person answers for a needs-review change (context first, question last), or
 * undefined for the other tiers.
 */
export function contextChangeQuestion(
  change: FocusContextChange,
  label: string,
): string | undefined {
  if (change.tier !== 'needs-review') return undefined;
  if (change.kind === 'route-change') {
    return `The address changed to ${change.detail ?? 'another route'} when ${label} received keyboard focus, but nothing on the page looked different a moment later. Does the view change for people, for example once new content has loaded?`;
  }
  if (change.kind === 'content-replaced') {
    return `Most of the page went away when ${label} received keyboard focus, with nothing activated. Is that a change of context that leaves keyboard and screen reader users somewhere they did not ask to go, rather than content that belongs to ${label}?`;
  }
  return undefined;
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
  /** The element was a hidden 1-pixel sentinel (focus traps that forward focus). */
  tiny?: boolean;
  /** What the press changed on screen, when it was measured. */
  view?: ViewChange;
}

/**
 * A navigation, a new window or a route change made outside a focus event (a timer, a slow
 * response) or reported late (a popup), so it may belong to an earlier press.
 */
export interface LateEvent {
  kind: 'navigation' | 'new-window' | 'route-change' | 'focus-moved';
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

/** Longest handler source read for `handlerMovesFocus`. */
export const MAX_FOCUS_HANDLER_SOURCE = 4000;

/**
 * Whether a `focus` or `focusin` handler's source moves focus somewhere: it calls `.focus(`.
 * Such a handler may move focus on a timer, and only when the element still has focus then
 * (`if (document.activeElement === size) quantity.focus()`), which the walk can miss: its own
 * measurements blur the stop, and Tab moves on, before the timer fires. Pure; reads at most
 * `MAX_FOCUS_HANDLER_SOURCE` characters.
 */
export function handlerMovesFocus(source: string): boolean {
  return /\.focus\s*\(/.test(source.slice(0, MAX_FOCUS_HANDLER_SOURCE));
}

/**
 * Elements the walk reached whose own `focus` or `focusin` handler moves focus (`movers`), in
 * walk order, once each, leaving out those the walk already reported (`known`) and focus-trap
 * sentinels (`tiny`), which forward focus on purpose. They are
 * confirmed after the walk like late changes, because the confirmation keeps the element
 * focused for the whole wait. Pure.
 */
export function focusHandlerCandidates(
  presses: readonly PressWindow[],
  movers: ReadonlySet<string>,
  known: ReadonlySet<string> = new Set(),
): string[] {
  const out: string[] = [];
  for (const { trigger, tiny } of presses) {
    if (tiny || !movers.has(trigger) || known.has(trigger) || out.includes(trigger)) continue;
    out.push(trigger);
  }
  return out;
}

/** The kinds of change that are watched for a settle window after each press. */
export type SettledKind = 'navigation' | 'new-window' | 'route-change' | 'focus-moved';

/** Which settle-window kinds a log holds. Pure. */
export function settledKinds(press: FocusPressInput): Set<SettledKind> {
  const kinds = new Set<SettledKind>();
  if (press.navigations.length) kinds.add('navigation');
  if (press.windowsOpened.length) kinds.add('new-window');
  if ((press.routeChanges ?? []).some(isRouteChange)) kinds.add('route-change');
  // Nothing was newly focused during a background wait: anything that got focus, the page did.
  if (press.focused.length) kinds.add('focus-moved');
  return kinds;
}

/**
 * Pure analysis for a confirmation: after the walk the engine focused `trigger` by itself (no
 * scrolling) and watched for the settle window. A navigation or a new window is a `violation`, as
 * in the walk. A route change is `likely`, because an address change alone doesn't prove the view
 * changed. `view` is what the same element's press changed on screen during the walk (the
 * confirmation can't measure it: the walk already left the new view in place). When nothing
 * visible changed at all, the route change is a question (`needs-review`); when most of the page
 * was replaced, the measurement goes with the finding as evidence. Focus moved away to an
 * unrelated element within the wait (a focus handler on a timer) is `likely`, as in the walk;
 * focus staying, delegated into the element, or brought back by a modal's trap is not reported.
 * A kind the page also produced while nothing new had focus (`background`) is the page's own
 * timer, never the element's.
 */
export function detectSettledChange(
  press: FocusPressInput,
  trigger: string,
  background: ReadonlySet<SettledKind> = new Set(),
  view?: ViewChange,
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
    const tier: Tier = view && viewVerdict(view) === 'unchanged' ? 'needs-review' : 'likely';
    return {
      kind: 'route-change',
      tier,
      trigger,
      detail: route.to,
      confirmed: true,
      ...(view ? { view } : {}),
    };
  }
  const final = press.finalSelector;
  if (
    final !== null &&
    final !== trigger &&
    !press.finalRelated &&
    !press.finalHeldByModal &&
    !press.focused[0]?.tiny &&
    !background.has('focus-moved')
  ) {
    return { kind: 'focus-moved', tier: 'likely', trigger, detail: final, confirmed: true };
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
  'content-replaced': 6,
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
