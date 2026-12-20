import type { RuleMeta } from '@clear-a11y/core';
import { normalizeName } from '../lib/normalize-name.js';

export const toggleStateMissingRule: RuleMeta = {
  id: 'at/toggle-state-missing',
  engine: 'engine-at',
  wcag: ['4.1.2'],
  tier: 'likely',
  title: 'Toggle button without pressed state',
  description:
    'A button switches its own look on and off each time it is pressed (a "favourite" heart that fills in, a "Bold" button that stays highlighted), but it has no `aria-pressed` and its name stays the same. The on/off state is shown only by the look, so screen reader users hear the same "button" whether it is on or off.',
  fix: 'Make it a toggle button: add `aria-pressed="false"` and set it to "true" when it is on (and back). Keep the name the same ("Bold", "Favourite"). Or, if you would rather change the name ("Add to favourites" / "Remove from favourites"), change the visible text and the accessible name together and leave `aria-pressed` off.',
};

/** What a plain button looked like and exposed at one moment: before, after one press, after two. */
export interface PlainButtonStep {
  /** Signature of the button's drawn look (its styles, parts, pseudo-elements and icons). */
  look: string;
  /** Two reads a moment apart agreed (nothing was still animating). */
  stable: boolean;
  /** Accessible name. */
  name: string;
  /** Visible text. */
  text: string;
  /** Every state attribute it has (`aria-pressed`, `aria-checked`, `aria-expanded`, `aria-selected`, `aria-current`), as one string. */
  state: string;
  /** Signature of the page's root: classes, data attributes, colours (a theme switch changes it). */
  page: string;
}

export interface ToggleStateMissingInput {
  /** The button already has `aria-expanded`, `aria-pressed`, a popup or `popovertarget`. */
  declaresState: boolean;
  /** The first press showed or hid a section (that is `at/expanded-state-missing`'s concern). */
  revealsContent: boolean;
  /** Before, after the first press, after the second press. */
  steps: readonly PlainButtonStep[];
}

/**
 * Pure analysis for at/toggle-state-missing: a plain button whose own look changes on the first
 * press and changes back on the second (an on/off toggle), while its name, visible text and state
 * attributes stay the same, nothing on the page is shown or hidden, and the page as a whole is not
 * restyled (a dark-mode switch restyles everything, the button included, and is its own visible
 * result).
 */
export function detectToggleStateMissing(input: ToggleStateMissingInput): boolean {
  if (input.declaresState || input.revealsContent) return false;
  const [s0, s1, s2] = input.steps;
  if (!s0 || !s1 || !s2) return false;
  if (!input.steps.every((s) => s.stable)) return false;
  if (s1.look === s0.look || s2.look !== s0.look) return false;
  const same = (f: (s: PlainButtonStep) => string) => f(s1) === f(s0) && f(s2) === f(s0);
  return (
    same((s) => normalizeName(s.name)) &&
    same((s) => normalizeName(s.text)) &&
    same((s) => s.state) &&
    same((s) => s.page)
  );
}
