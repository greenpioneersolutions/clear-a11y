import type { RuleMeta } from '@clear-a11y/core';

export const stateChangeContrastRule: RuleMeta = {
  id: 'visual/state-change-contrast',
  engine: 'engine-visual',
  wcag: ['1.4.11'],
  tier: 'likely',
  title: 'Checked state or slider value has low contrast',
  description:
    'A custom checkbox, radio button, switch or slider shows its state (checked or not, or where the value is) only with colors that differ by less than 3:1. People with low vision cannot tell whether the box is checked or where the slider is set.',
  fix: 'Show the state with a mark or fill that has at least 3:1 contrast against the colors next to it: for example a dark check mark or a dark fill on a white box, and a slider thumb that stands out from its track.',
};

/** Pixels compared between the two states of a native control (checked and not, or two values). */
export interface StateChangeContrastInput {
  /** Pixels whose color differs between the two states (beyond encoder noise). */
  changed: number;
  /** Changed pixels whose two colors have at least 3:1 contrast with each other. */
  strong: number;
  /** The drawn box's shorter side, in CSS px. */
  shortSide: number;
}

/** Changed pixels needed before the comparison says anything: a state that draws nothing is not measured. */
export const MIN_STATE_CHANGE_PIXELS = 6;

/**
 * Strong pixels needed for the state to count as shown: half the box's shorter side, as engine-
 * keyboard asks of a focus indicator, and at least 4. A check mark or a dot is far above this.
 */
export function minStrongPixels(shortSide: number): number {
  return Math.max(4, Math.round(shortSide / 2));
}

/**
 * Pure analysis: true when the control visibly changes between its two states but almost none of
 * the change reaches 3:1. No change at all is not a finding: a page may draw the state with a
 * script that the silent state change in the engine does not run.
 */
export function detectStateChangeContrast(input: StateChangeContrastInput): boolean {
  if (input.changed < MIN_STATE_CHANGE_PIXELS) return false;
  return input.strong < minStrongPixels(input.shortSide);
}
