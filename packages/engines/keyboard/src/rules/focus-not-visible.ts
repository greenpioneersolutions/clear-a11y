import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { FocusChange } from '../lib/pixels.js';

export const focusNotVisibleRule: RuleMeta = {
  id: 'keyboard/focus-not-visible',
  engine: 'engine-keyboard',
  wcag: ['2.4.7'],
  tier: 'violation',
  title: 'Focus indicator not visible',
  description:
    'Nothing on screen changes when this control receives keyboard focus, so sighted keyboard and switch users cannot tell where they are. A violation when the focused and unfocused pixels are identical; likely when Tab lands on an element that is clipped, off screen or transparent while it has focus and nothing else on screen changes, or when an arrow key moves focus (or aria-activedescendant) to an item inside a widget and the item looks the same; needs review when the change is tiny, has less than 3:1 contrast or only moves content by a pixel or two, or when focus is inside an iframe whose page draws its own indicator. Controls that share one focus style get one finding.',
  fix: 'Do not remove the outline without a replacement. Add a :focus-visible style with at least 3:1 contrast against the unfocused state, e.g. `a:focus-visible { outline: 3px solid #1a5fb4; outline-offset: 2px; }`. An element hidden on purpose must either appear when it receives focus (a skip link) or leave the Tab order while hidden (`hidden`, `inert` or `visibility: hidden` on a closed menu). Inside a widget, style the item arrow keys move to: `[role=tab]:focus-visible` for a roving tabindex, or the option `aria-activedescendant` names (`[role=option].active { outline: 2px solid #1a5fb4; }`).',
};

/**
 * - `none`: no pixel changed between the unfocused and focused crops (deterministic).
 * - `weak`: something changed, but too little, too faint, or only content moving.
 * - `visible`: a strong enough change.
 * - `hidden`: Tab landed on an element nobody can see while it has focus (see
 *   `invisibleFocusStop`), and nothing else in the viewport changed.
 */
export type FocusIndicator = 'none' | 'weak' | 'visible' | 'hidden';

/**
 * Pure analysis for keyboard/focus-not-visible. `shortSide` is the smaller side of the
 * element's box in CSS pixels. `onlyShift` is `isOnlyShift(unfocused, focused)`.
 *
 * - `none`: no pixel changed between the unfocused and focused crops (deterministic).
 * - `visible`: enough changed pixels have at least 3:1 contrast with their unfocused color
 *   (at least half the short side, minimum 6 px: a 1 px line along a small control).
 * - `weak`: something changed, but too little or too faint to be sure, or the only change is
 *   content moving by a pixel or two (a border swapped for an outline of the same color).
 */
export function classifyFocusIndicator(
  change: FocusChange,
  shortSide: number,
  onlyShift = false,
): Exclude<FocusIndicator, 'hidden'> {
  if (change.changed === 0) return 'none';
  if (onlyShift) return 'weak';
  const needed = Math.max(6, Math.ceil(shortSide / 2));
  return change.strong >= needed ? 'visible' : 'weak';
}

/** What the engine read inside a frame Tab moved focus into: its own Tab stops (`frameTabbable`). */
export interface FrameInside {
  /** Visible elements in the frame document's own Tab order. */
  count: number;
}

/**
 * Pure: should a frame stop with no visible change be asked about (`FRAME_FOCUS_QUESTION`)? Not
 * when the frame's document was read and has nothing in its own Tab order (#196, the GDS iframe
 * pages, whose frame shows a heading and a paragraph). Tab then puts focus on the frame's document
 * itself, like the top page's own document before the first Tab: there is no control in it whose
 * focus indicator could be missing. Asked when the frame couldn't be read (another site that
 * blocks it, a frame that didn't load offline) or holds controls.
 */
export function askAboutFrameFocus(inside: FrameInside | null): boolean {
  return inside === null || inside.count > 0;
}

/** Asked when focus is inside an iframe, where the indicator is drawn by a page we can't see. */
export const FRAME_FOCUS_QUESTION =
  'Keyboard focus moves into this embedded frame, which Clear A11Y cannot look inside (it may come from another site or not load offline). When you Tab into it, can you see where focus is?';

/**
 * The tier to report, or `null` for a visible indicator. No pixel change is a `violation`,
 * except when focus is inside an iframe: its indicator is drawn by the framed page, which may be
 * cross-origin or blocked during an offline scan, so an unchanged frame box proves nothing and a
 * person checks it (`needs-review`). A weak change is always `needs-review`. A hidden stop is
 * `likely`: the element is out of sight and nothing in the viewport changed, but a focus style
 * could still be drawn somewhere the viewport doesn't show.
 */
export function focusNotVisibleTier(indicator: FocusIndicator, inFrame: boolean): Tier | null {
  if (indicator === 'visible') return null;
  if (indicator === 'hidden') return 'likely';
  return indicator === 'none' && !inFrame ? 'violation' : 'needs-review';
}

/**
 * The tier for an item an arrow key moved focus to inside a composite widget (#192), or `null` for
 * a visible indicator. No change is `likely`, not `violation`: the comparison is between two
 * states of the widget (the item active, then the next item active), not one element focused and
 * blurred, and a widget may draw its indicator outside the item's box. A weak change is
 * `needs-review`, as for Tab stops.
 */
export function compositeFocusTier(indicator: Exclude<FocusIndicator, 'hidden'>): Tier | null {
  if (indicator === 'visible') return null;
  return indicator === 'none' ? 'likely' : 'needs-review';
}

/** Asked when the item an arrow key moved to shows only a faint change. */
export const COMPOSITE_FOCUS_QUESTION =
  'An arrow key moved focus to this item inside the widget, and its look changed only a little. Can you see which item has focus?';
