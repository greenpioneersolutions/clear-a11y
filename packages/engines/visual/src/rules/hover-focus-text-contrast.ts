import { compareTiers, type RuleMeta, type Tier } from '@clear-a11y/core';
import type { GlyphContrast } from '../lib/pixels.js';
import { detectContrastOverBackground } from './contrast-over-background.js';

export const hoverFocusTextContrastRule: RuleMeta = {
  id: 'visual/hover-focus-text-contrast',
  engine: 'engine-visual',
  wcag: ['1.4.3'],
  tier: 'violation',
  title: 'Low contrast text on hover or focus',
  description:
    'The text of a link, button or other control has less contrast than 4.5:1 (3:1 for large text) while it is hovered or has keyboard focus, measured on the real pixels behind its letters, and less than it has at rest. SC 1.4.3 applies to text in every state people see it in. People with low vision lose the label at the moment they point at it or tab to it; rules scanners only check the resting colors.',
  fix: 'Give the `:hover` and `:focus` (or `:focus-visible`) styles a text color with a contrast ratio of at least 4.5:1 (3:1 for large text) against the background shown in that state. When the state changes the background, check the text color against the new background, not the old one.',
};

/** Which state a measurement was taken in. */
export type InteractionState = 'hover' | 'focus';

/** One text element of a control, measured in a state and at rest. */
export interface StateTextMeasure {
  /** Per-glyph-pixel contrast in the state (hovered, or focused from the keyboard). */
  state: GlyphContrast | undefined;
  /** The ratio the text needs in that state (its size and weight there). */
  threshold: number;
  /** The same text at rest (pointer away, no focus). Undefined when it couldn't be measured. */
  rest: GlyphContrast | undefined;
  /** The ratio the text needs at rest. */
  restThreshold: number;
}

/**
 * Pure analysis for visual/hover-focus-text-contrast. The state is judged like text over a
 * background (`detectContrastOverBackground`): `violation` when the median glyph pixel is under
 * the threshold, `likely` when only the worst 10% is. It is reported only when the state is worse
 * than rest: text that already fails at rest is the default-state rules' finding
 * (`static/color-contrast`, `visual/contrast-over-background`), and the hover or focus style
 * didn't cause it.
 */
export function detectHoverFocusTextContrast(m: StateTextMeasure): Tier | undefined {
  const inState = detectContrastOverBackground(m.state, m.threshold);
  if (!inState) return undefined;
  const atRest = detectContrastOverBackground(m.rest, m.restThreshold);
  if (atRest && compareTiers(inState, atRest) >= 0) return undefined;
  return inState;
}

/** A control's text, measured in its hover and focus states, as the engine reports it. */
export interface StateVerdict {
  state: InteractionState;
  tier: Tier;
}

/**
 * Pure: the tier of one control's finding from the verdicts of its states and text elements (one
 * finding per control): the most severe. Undefined when none failed.
 */
export function controlTier(verdicts: readonly StateVerdict[]): Tier | undefined {
  let worst: Tier | undefined;
  for (const v of verdicts) if (!worst || compareTiers(v.tier, worst) < 0) worst = v.tier;
  return worst;
}
