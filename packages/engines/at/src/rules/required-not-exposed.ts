import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  nameHasAsterisk,
  nameSaysRequired,
  requiredCueIn,
  type RequiredCue,
} from '../lib/form-cues.js';

export const requiredNotExposedRule: RuleMeta = {
  id: 'at/required-not-exposed',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'likely',
  title: 'Required field not exposed as required',
  description:
    'A field\'s label shows that it is required, with an asterisk or the word "required", but the field has no required or aria-required="true" and its accessible name doesn\'t say "required". Sighted users see the marker; screen readers announce the field as optional, or read the asterisk as "star" with no meaning.',
  fix: 'Add the required attribute (or aria-required="true" on a custom control or a radio group). Keep the visible marker, and say once, in text above the form, what the asterisk means.',
};

export interface RequiredNotExposedInput {
  /** What a sighted user reads as the label (or the group's question), with CSS-inserted text. */
  visibleLabel: string;
  /** The accessible name as a screen reader reads it (aria-hidden text left out). */
  spokenLabel: string;
  /** `required`, or `aria-required="true"` on the field or on its group. */
  required: boolean;
  /** Visible text on the page says what the asterisk means (see `explainsAsterisk`). */
  asteriskExplained: boolean;
}

export interface RequiredNotExposedResult {
  cue: Exclude<RequiredCue, null>;
  tier: Tier;
}

/**
 * Pure analysis for at/required-not-exposed (1.3.1, ARIA2, H90): the label shows a required
 * cue that is neither a required state nor the word "required" in the name. An asterisk that is
 * read aloud as part of the name, on a page that explains it, puts the information in text, so
 * that case is `needs-review`; a hidden asterisk, or one nobody explains, is `likely`.
 */
export function detectRequiredNotExposed(
  input: RequiredNotExposedInput,
): RequiredNotExposedResult | null {
  if (input.required) return null;
  const cue = requiredCueIn(input.visibleLabel);
  if (!cue || nameSaysRequired(input.spokenLabel)) return null;
  const readAndExplained =
    cue === 'asterisk' && nameHasAsterisk(input.spokenLabel) && input.asteriskExplained;
  return { cue, tier: readAndExplained ? 'needs-review' : 'likely' };
}
