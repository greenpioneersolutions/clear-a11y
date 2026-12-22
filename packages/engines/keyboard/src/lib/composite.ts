import type { Rect } from '@clear-a11y/core';
import type { CompositeFacts } from './page-scripts.js';

/**
 * Focus that moves inside a composite widget (#192, "focus inside widgets"). Tab reaches a
 * composite widget once; arrow keys then move focus between its items (a roving `tabindex`), or
 * move `aria-activedescendant` while DOM focus stays on the container or the input. The Tab walk
 * only measures the stop Tab reached, so a widget can show a ring on that stop and nothing at all
 * on the item an arrow key moves to.
 */

export type ArrowKey = 'ArrowDown' | 'ArrowUp' | 'ArrowLeft' | 'ArrowRight';

/** How focus moves inside the widget, and the arrow keys that move it forward and back. */
export interface CompositeMove {
  /**
   * `roving`: an arrow key moves DOM focus to the next item. `activedescendant`: DOM focus stays,
   * and `aria-activedescendant` names the item that should look focused.
   */
  kind: 'roving' | 'activedescendant';
  key: ArrowKey;
  back: ArrowKey;
  /** Selector of the widget (the container, or the focused element for `activedescendant`). */
  container: string;
}

/** Item roles whose focus a container moves with arrow keys. */
const ITEM_ROLES = new Set([
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'treeitem',
  'gridcell',
  'row',
  'radio',
]);
/** Containers whose focusable children move with arrow keys whatever their role. */
const ANY_CHILD = new Set(['toolbar', 'grid']);
/** Containers whose items sit in a row unless `aria-orientation` says otherwise. */
const HORIZONTAL = new Set(['tablist', 'menubar', 'toolbar']);
/** Input types a combobox can be (arrow keys don't change their value). */
const TEXT_TYPES = new Set(['', 'text', 'search', 'email', 'url', 'tel']);

/**
 * Pure: whether arrow keys move focus inside the widget the focused element belongs to, how, and
 * with which keys. Null for anything else, including native controls whose value an arrow key
 * would change (`select`, range and number inputs, native radios) and text areas.
 */
export function compositeMove(f: CompositeFacts): CompositeMove | null {
  if (f.tag === 'select' || f.tag === 'textarea' || f.tag === 'iframe' || f.tag === 'frame') {
    return null;
  }
  if (f.tag === 'input' && !(f.role === 'combobox' && TEXT_TYPES.has(f.inputType))) return null;
  let kind: CompositeMove['kind'];
  let horizontal: boolean;
  if (f.activeDescendant || (f.role === 'combobox' && f.controls)) {
    kind = 'activedescendant';
    horizontal = f.orientation
      ? f.orientation === 'horizontal'
      : HORIZONTAL.has(f.role || f.containerRole);
  } else if (f.containerRole && (ITEM_ROLES.has(f.role) || ANY_CHILD.has(f.containerRole))) {
    kind = 'roving';
    // In a grid, arrow keys move between cells, whatever control a cell holds (a date picker's
    // day buttons): Right Arrow moves to the next one.
    const cells = f.role === 'gridcell' || (f.containerRole === 'grid' && f.role !== 'row');
    horizontal = f.orientation
      ? f.orientation === 'horizontal'
      : HORIZONTAL.has(f.containerRole) || cells;
  } else {
    return null;
  }
  if (!f.container) return null;
  const forward: ArrowKey = horizontal ? (f.rtl ? 'ArrowLeft' : 'ArrowRight') : 'ArrowDown';
  const back: ArrowKey = horizontal ? (f.rtl ? 'ArrowRight' : 'ArrowLeft') : 'ArrowUp';
  return { kind, key: forward, back, container: f.container };
}

/** Least share of the crop that must stay after masking the next item's box. */
export const MIN_UNMASKED = 0.4;

/** True when two rects are the same within a pixel (the item didn't move between the shots). */
export function sameRect(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.x - b.x) <= 1 &&
    Math.abs(a.y - b.y) <= 1 &&
    Math.abs(a.width - b.width) <= 1 &&
    Math.abs(a.height - b.height) <= 1
  );
}

/** The intersection of two rects, or null when they don't overlap. */
export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}
