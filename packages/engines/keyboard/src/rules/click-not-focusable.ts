import type { RuleMeta, Tier } from '@clear-a11y/core';

export const clickNotFocusableRule: RuleMeta = {
  id: 'keyboard/click-not-focusable',
  engine: 'engine-keyboard',
  wcag: ['2.1.1'],
  tier: 'likely',
  title: 'Clickable element not reachable by keyboard',
  description:
    'This element reacts to mouse clicks but cannot receive keyboard focus, and nothing focusable around it offers the same action. Keyboard-only, switch and voice users cannot use it.',
  fix: 'Use a real control: `<button type="button">` for actions or `<a href>` for navigation. If you must keep the element, add `tabindex="0"`, a role and Enter/Space key handlers.',
};

export interface ClickCandidate {
  /** A click/mousedown/pointerdown listener is attached directly to the element. */
  hasListener: boolean;
  /** An inline `onclick` attribute or property. */
  hasOnclick: boolean;
  /** Computed `cursor: pointer` (the topmost element of a pointer region). */
  pointerCursor: boolean;
  /** The element, an ancestor or a descendant can receive focus. */
  focusableNearby: boolean;
  visible: boolean;
  /**
   * A click listener on a container (often `document`) tests targets with a selector this element
   * matches (`event.target.closest('.card')`): event delegation (F54).
   */
  delegated?: boolean;
  /**
   * A click on a fresh load changed the page (`true`), changed nothing (`false`), or was not
   * tried (undefined: over `keyboard.maxPointerProbes`, a risky name, or a page that kept changing).
   */
  clickChanged?: boolean;
  /** Set when the element is (or sits in) an item of a composite widget: see `CompositeItem`. */
  composite?: CompositeItem;
}

/**
 * An option, menu item, tree item, grid cell or row inside a listbox, menu, menubar, grid,
 * treegrid or tree. Such items need no Tab stop of their own: arrow keys reach them from one
 * focusable owner, through `aria-activedescendant` or a roving `tabindex`.
 */
export interface CompositeItem {
  itemRole: string;
  containerRole: string;
  /**
   * How the keyboard reaches the items, or null when nothing focusable owns them:
   * - `container`: the container takes focus (`tabindex`), with or without `aria-activedescendant`;
   * - `activedescendant`: a focusable element's `aria-activedescendant` names an item in it;
   * - `combobox`: a focusable combobox controls or owns the container (focus stays in the input);
   * - `roving`: another item of the container is in the Tab order (roving `tabindex`).
   */
  via: 'container' | 'activedescendant' | 'combobox' | 'roving' | null;
  /** Selector of the focusable owner, when `via` is set. */
  owner?: string;
  /**
   * A key listener (keydown, keyup or keypress) on the owner, an element around it or the
   * document, or a `window.onkeydown` handler. Undefined when the page's listeners could not be
   * read.
   */
  keyListener?: boolean;
}

/**
 * Pure: whether a composite widget gives its item a keyboard path, so a click handler on the item
 * is not a 2.1.1 barrier: a focusable owner reaches it (`via`), and a key listener there can move
 * the active item. Without a focusable owner, or with one that listens to no keys, the item is
 * still reported. Unread listeners prove nothing, so they keep the finding.
 */
export function compositeKeyboardPath(item: CompositeItem | undefined): boolean {
  return !!item && item.via !== null && item.keyListener === true;
}

/**
 * Pure analysis for keyboard/click-not-focusable. Returns the tier, or null when not a barrier:
 * `likely` with a click handler on the element, or when a click on a fresh load changed the page;
 * `needs-review` with only a pointer cursor. A delegated handler's match (no pointer cursor)
 * counts only when its click changed the page: such handlers often only test where a click landed
 * (to close a menu on a click outside it), so a match alone proves nothing. A pointer cursor whose
 * click changed nothing keeps its question, since some effects (a sound, a download) can't be
 * seen in the page. An item of a composite widget that a focusable owner reaches with arrow keys
 * (`compositeKeyboardPath`) is not a barrier.
 */
export function classifyClickCandidate(c: ClickCandidate): Tier | null {
  if (!c.visible || c.focusableNearby) return null;
  if (compositeKeyboardPath(c.composite)) return null;
  if (c.hasListener || c.hasOnclick) return 'likely';
  if (c.clickChanged === true) return 'likely';
  if (c.pointerCursor) return 'needs-review';
  return null;
}

/**
 * Whether a real click should decide this candidate (#193): it isn't `likely` from its own
 * handler, and a click that changed the page would make it a finding. True for pointer cursors
 * (`needs-review` until clicked) and for delegated matches, which are nothing until clicked.
 */
export function needsClickProbe(c: ClickCandidate): boolean {
  if (c.clickChanged !== undefined || !(c.pointerCursor || c.delegated)) return false;
  const now = classifyClickCandidate(c);
  return now !== 'likely' && classifyClickCandidate({ ...c, clickChanged: true }) === 'likely';
}
