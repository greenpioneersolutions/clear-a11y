import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { FocusChange } from '../lib/pixels.js';

export const focusNotVisibleRule: RuleMeta = {
  id: 'keyboard/focus-not-visible',
  engine: 'engine-keyboard',
  wcag: ['2.4.7'],
  tier: 'violation',
  title: 'Focus indicator not visible',
  description:
    'Nothing on screen changes when this control receives keyboard focus, so sighted keyboard and switch users cannot tell where they are. A violation when the focused and unfocused pixels are identical; needs review when the change is tiny or has less than 3:1 contrast, or when focus is inside an iframe whose page draws its own indicator.',
  fix: 'Do not remove the outline without a replacement. Add a :focus-visible style with at least 3:1 contrast against the unfocused state, e.g. `a:focus-visible { outline: 3px solid #1a5fb4; outline-offset: 2px; }`.',
};

export type FocusIndicator = 'none' | 'weak' | 'visible';

/**
 * Pure analysis for keyboard/focus-not-visible. `shortSide` is the smaller side of the
 * element's box in CSS pixels.
 *
 * - `none`: no pixel changed between the unfocused and focused crops (deterministic).
 * - `visible`: enough changed pixels have at least 3:1 contrast with their unfocused color
 *   (at least half the short side, minimum 6 px: a 1 px line along a small control).
 * - `weak`: something changed, but too little or too faint to be sure.
 */
export function classifyFocusIndicator(change: FocusChange, shortSide: number): FocusIndicator {
  if (change.changed === 0) return 'none';
  const needed = Math.max(6, Math.ceil(shortSide / 2));
  return change.strong >= needed ? 'visible' : 'weak';
}

/** Asked when focus is inside an iframe, where the indicator is drawn by a page we can't see. */
export const FRAME_FOCUS_QUESTION =
  'Keyboard focus moves into this embedded frame, which Clear A11Y cannot look inside (it may come from another site or not load offline). When you Tab into it, can you see where focus is?';

/**
 * The tier to report, or `null` for a visible indicator. No pixel change is a `violation`,
 * except when focus is inside an iframe: its indicator is drawn by the framed page, which may be
 * cross-origin or blocked during an offline scan, so an unchanged frame box proves nothing and a
 * person checks it (`needs-review`). A weak change is always `needs-review`.
 */
export function focusNotVisibleTier(indicator: FocusIndicator, inFrame: boolean): Tier | null {
  if (indicator === 'visible') return null;
  return indicator === 'none' && !inFrame ? 'violation' : 'needs-review';
}
