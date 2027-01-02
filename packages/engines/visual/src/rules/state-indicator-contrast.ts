import type { RuleMeta, Tier } from '@clear-a11y/core';
import { MIN_STATE_CHANGE_PIXELS, minStrongPixels } from './state-change-contrast.js';

export const stateIndicatorContrastRule: RuleMeta = {
  id: 'visual/state-indicator-contrast',
  engine: 'engine-visual',
  wcag: ['1.4.11'],
  tier: 'violation',
  title: 'Selected, checked or pressed state has a faint indicator',
  description:
    'The only thing that shows which tab is selected, whether a switch or custom checkbox is on, whether a toggle button is pressed or which link is the current page is a change with less than 3:1 contrast against the colors next to it, such as a pale underline or a pale thumb. People with low vision cannot tell the states apart.',
  fix: 'Draw the state with something that has at least 3:1 contrast against the colors next to it: a dark underline or bar under the selected tab, a thumb that stands out from its track, a dark fill or check mark, or bold text.',
};

/** What the engine measured for one widget in its two states (`measureStateIndicator`). */
export interface StateIndicatorContrastInput {
  /** Pixels whose color differs between the two states (beyond encoder noise). */
  changed: number;
  /** Changed pixels whose two colors have at least 3:1 contrast with each other. */
  strong: number;
  /** The widget's shorter side, in CSS px. */
  shortSide: number;
  /**
   * How far the changed part stands out, in the "on" state, from the colors right around it: the
   * 90th percentile contrast of the changed pixels against the most common unchanged color next
   * to them. 1 when nothing changed.
   */
  adjacentRatio: number;
  /**
   * Share of the changed pixels (in the "on" state) taken by their three most common colors. A
   * flat indicator is close to 1; a gradient, a photo or a blur is far below.
   */
  solidShare: number;
  /** The widget's own shot was the same before and after (no animation, put back exactly). */
  stable: boolean;
  /**
   * The "off" look was checked against a real widget in that state: after the engine gave the
   * widget its peer's state attribute and classes, every computed color, border, shadow, font and
   * position of the widget, its `::before`/`::after` and its descendants matched the peer's.
   */
  verified: boolean;
  /** A gradient or image is drawn on the widget or inside it, in either state. */
  imagery: boolean;
  /**
   * The change is the widget's background color, edge to edge, with no mark appearing or moving.
   * Understanding 1.4.11 ("Relationship with Use of Color") says a state shown only by a change of
   * color is more likely a 1.4.1 failure than a 1.4.11 one, so a person decides.
   */
  fill: boolean;
}

/** Share of the changed pixels their top three colors must cover for the change to count as flat. */
export const MIN_SOLID_SHARE = 0.7;

/**
 * Strong pixels a `violation` tolerates: anti-aliased edges can blend a pixel or two across 3:1
 * when something moves. More than this and some part of the change may be what people see.
 */
export const STRONG_NOISE = 2;

/**
 * Pure analysis (#194 item 2b): the tier of the finding, or undefined when there is none.
 *
 * - Nothing is reported when the shot wasn't stable, too little changed (the state may be drawn
 *   by a script the engine didn't run), enough of the change reaches 3:1 (a dark underline, bold
 *   text, an icon, a thumb that stands out), or the changed part reaches 3:1 against the colors
 *   next to it (a change of hue between two strong colors, which Understanding 1.4.11 leaves to
 *   SC 1.4.1).
 * - `needs-review` when the change is drawn with a gradient, an image or many colors, where the
 *   measurement is uncertain, or when it is only a new background color across the whole widget
 *   (Understanding 1.4.11 leans to SC 1.4.1 there).
 * - `violation` when a flat mark (an underline, a thumb, a dot) appears or moves, none of the
 *   change reaches 3:1 (up to `STRONG_NOISE` pixels) and the "off" look was verified against a
 *   real widget in that state.
 * - `likely` otherwise: a few pixels reach 3:1, or the "off" look couldn't be verified.
 */
export function stateIndicatorTier(input: StateIndicatorContrastInput): Tier | undefined {
  if (!input.stable || input.changed < MIN_STATE_CHANGE_PIXELS) return undefined;
  if (input.strong >= minStrongPixels(input.shortSide)) return undefined;
  if (input.adjacentRatio >= 3) return undefined;
  if (input.imagery || input.solidShare < MIN_SOLID_SHARE || input.fill) return 'needs-review';
  if (input.verified && input.strong <= STRONG_NOISE) return 'violation';
  return 'likely';
}

/** Pure: true when the measurement is a finding of any tier. */
export function detectStateIndicatorContrast(input: StateIndicatorContrastInput): boolean {
  return stateIndicatorTier(input) !== undefined;
}
