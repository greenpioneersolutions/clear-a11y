import type { RuleMeta } from '@clear-a11y/core';
import type { RingContrast, Rgb } from '../lib/pixels.js';

export const focusIndicatorContrastRule: RuleMeta = {
  id: 'keyboard/focus-indicator-contrast',
  engine: 'engine-keyboard',
  wcag: ['1.4.11'],
  tier: 'likely',
  title: 'Focus indicator contrast too low',
  description:
    'The focus indicator the author drew (an outline, ring, border or background that appears when a control receives keyboard focus) has less than 3:1 contrast with both the colors next to it: the fill inside the control and the background outside it. People with low vision cannot see where focus is. Measured on the pixels that change on focus; likely, because another part of the indicator, or a part outside the measured crop, could still provide the contrast. The browser default focus ring is exempt.',
  fix: 'Give the focus indicator a color with at least 3:1 contrast against the background the control sits on (for a ring outside the control) or against the control’s own fill (for a ring inside it), e.g. `a:focus-visible { outline: 3px solid #1a5fb4; outline-offset: 2px; }` on a white page. On a dark background use a light ring, or a two-color ring (`outline: 2px solid #fff; box-shadow: 0 0 0 4px #1a1a1a;`) that contrasts with any background.',
};

/** What the engine measured for one focused Tab stop. */
export interface FocusIndicatorContrastInput {
  /** `ringContrast` of the unfocused and focused crops. */
  ring: RingContrast;
  /** The smaller side of the element's box, in CSS pixels. */
  shortSide: number;
  /**
   * The browser draws its own focus ring (`outline-style: auto`). Its colors come from the user
   * agent, which 1.4.11 exempts ("Default focus style").
   */
  outlineAuto: boolean;
  /** Focus is inside an iframe: the framed page draws the indicator. */
  inFrame: boolean;
  /** The only change is content moving by a pixel or two (`isOnlyShift`): not an indicator. */
  onlyShift: boolean;
}

/**
 * Pure analysis for keyboard/focus-indicator-contrast. True when the indicator is big enough to
 * be one (at least as many changed pixels as `classifyFocusIndicator` asks for: half the short
 * side, minimum 6) but fewer of its pixels than that reach 3:1 against the fill inside the
 * element or the background outside it. False when neither adjacent color could be read (a
 * picture or gradient behind the control), for the browser's own ring, inside an iframe, and when
 * the change only moves content (keyboard/focus-not-visible covers those).
 */
export function detectFocusIndicatorContrast(input: FocusIndicatorContrastInput): boolean {
  const { ring } = input;
  if (input.outlineAuto || input.inFrame || input.onlyShift) return false;
  if (!ring.inside && !ring.outside) return false;
  const needed = Math.max(6, Math.ceil(input.shortSide / 2));
  return ring.changed >= needed && ring.contrasting < needed;
}

/** `#rrggbb` for a color. Pure. */
export function hex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The measured sides for the finding's message: "1.36:1 against the #ffffff background outside
 * and 1.36:1 against the #ffffff fill inside". Only the sides that were read. Pure.
 */
export function ringSides(ring: RingContrast): string {
  const parts: string[] = [];
  if (ring.outside && ring.outsideRatio !== null) {
    parts.push(`${ring.outsideRatio}:1 against the ${hex(ring.outside)} background outside`);
  }
  if (ring.inside && ring.insideRatio !== null) {
    parts.push(`${ring.insideRatio}:1 against the ${hex(ring.inside)} fill inside`);
  }
  return parts.join(' and ');
}
