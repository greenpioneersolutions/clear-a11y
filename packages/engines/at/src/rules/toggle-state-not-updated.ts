import type { RuleMeta } from '@clear-a11y/core';
import { normalizeName } from '../lib/normalize-name.js';

export const toggleStateNotUpdatedRule: RuleMeta = {
  id: 'at/toggle-state-not-updated',
  engine: 'engine-at',
  wcag: ['4.1.2'],
  tier: 'violation',
  title: 'Toggle state not updated',
  description:
    'A toggle button (`aria-pressed`), custom checkbox (`role="checkbox"`) or switch (`role="switch"`) changes how it looks when it is pressed, but its `aria-pressed` or `aria-checked` stays the same. Screen reader users hear the old state ("not pressed", "not checked", "off") after they turn it on, so they cannot tell what the control is set to.',
  fix: 'Update the state attribute in the same handler that changes the look: set `aria-pressed` (toggle buttons) or `aria-checked` (checkboxes and switches) to "true" or "false" on every press, and "mixed" for a partly checked checkbox. Better still, style the control from the attribute (`[aria-pressed="true"] { ... }`) so the look and the state can never disagree. A native `<input type="checkbox">` (with `role="switch"` for a switch) keeps its state for you.',
};

/** What the control looked like and exposed at one moment: before, after one press, after two. */
export interface ToggleStep {
  /** Signature of the control's drawn look (its styles, parts, pseudo-elements and icons). */
  look: string;
  /** Two reads a moment apart agreed (nothing was still animating). */
  stable: boolean;
  /** Accessible name. */
  name: string;
  /** Value of the state attribute (`aria-pressed` or `aria-checked`), null when absent. */
  value: string | null;
}

export interface ToggleStateNotUpdatedInput {
  /** The attribute that carries this control's state. */
  attribute: 'aria-pressed' | 'aria-checked';
  /** Before, after the first press, after the second press. */
  steps: readonly ToggleStep[];
}

/** The press after which the look changed and the state did not. */
export interface StaleToggleState {
  /** 1 for the first press, 2 for the second. */
  press: 1 | 2;
  /** The value the attribute kept. */
  value: string;
}

/**
 * Pure analysis for at/toggle-state-not-updated. The control's look must change on both presses
 * (it keeps responding, so this is not a one-off effect such as a ripple), every read must be
 * stable, and its name must stay the same (a name that changes with the look says the state in
 * words, which is `at/name-not-updated`'s concern). Reports the first press after which the look
 * changed but the state attribute kept its value. A control with no state attribute at all is
 * left to axe-core's `aria-required-attr` (`static/aria-required-attr`), so it isn't reported
 * twice.
 */
export function detectToggleStateNotUpdated(
  input: ToggleStateNotUpdatedInput,
): StaleToggleState | null {
  const [s0, s1, s2] = input.steps;
  if (!s0 || !s1 || !s2) return null;
  if (!input.steps.every((s) => s.stable)) return null;
  if (s0.value === null) return null;
  if (s1.look === s0.look || s2.look === s1.look) return null;
  const n0 = normalizeName(s0.name);
  if (normalizeName(s1.name) !== n0 || normalizeName(s2.name) !== n0) return null;
  if (s1.value === s0.value) return { press: 1, value: s0.value };
  if (s1.value !== null && s2.value === s1.value) return { press: 2, value: s1.value };
  return null;
}
