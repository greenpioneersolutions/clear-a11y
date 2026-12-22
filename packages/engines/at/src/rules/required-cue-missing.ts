import type { RuleMeta } from '@clear-a11y/core';
import { isOptionalLabel, requiredCueIn } from '../lib/form-cues.js';

export const requiredCueMissingRule: RuleMeta = {
  id: 'at/required-cue-missing',
  engine: 'engine-at',
  wcag: ['3.3.2'],
  tier: 'needs-review',
  title: 'Required field not marked in visible text',
  description:
    'A form mixes required and optional fields, but a required field\'s label doesn\'t say so: no asterisk, no "required", and no note that all fields are required. Or the labels use an asterisk that no text on the page explains. People find out which fields they had to fill in only from the errors after they submit.',
  fix: 'Mark required fields in their label ("Email (required)", or an asterisk with "* required" said once above the form), or mark the optional ones "(optional)" and say that all other fields are required.',
};

/** One thing a person fills in: a field, or a group of radio buttons as a whole. */
export interface RequiredCueUnit {
  /** What a sighted user reads as its label (a group's question), with CSS-inserted text. */
  visibleLabel: string;
  /** `required` or `aria-required="true"`. */
  required: boolean;
  /**
   * People may expect it to be required: a text field, a menu or a radio group. A lone checkbox
   * is a yes/no choice that is naturally optional, so it is never a peer.
   */
  fillable: boolean;
}

export interface RequiredCueForm {
  units: readonly RequiredCueUnit[];
  /** Visible text says every field is required unless marked (see `saysAllRequired`). */
  allRequiredNote: boolean;
  /** Visible text says what the asterisk means (see `explainsAsterisk`). */
  asteriskExplained: boolean;
  /**
   * Visible text names the colour required fields are shown in ("Fields in red must be filled
   * in"; see `explainsColourCue`). That note is the instruction: whether colour alone may carry
   * it is 1.4.1 (states/required-color-only), not this rule.
   */
  colourNote?: boolean;
}

export type RequiredCueGap =
  | { index: number; reason: 'no-cue' }
  | { index: number; reason: 'asterisk-unexplained'; count: number };

/**
 * Pure analysis for at/required-cue-missing (3.3.2, G83, H90). In forms of two or more fields:
 *
 * - `no-cue`: a required field whose label carries no cue, when its form has another field that
 *   carries one (so the unmarked one reads as optional) or another fillable field that is neither
 *   required nor marked optional (so nobody can tell them apart). A note that all fields are
 *   required, or "(optional)" on every optional field, is enough (the GOV.UK pattern). So is a
 *   note that names the colour the required fields are shown in ("Fields in red must be filled
 *   in"): the colour cue is then explained in text, and colour alone is a 1.4.1 question.
 * - `asterisk-unexplained`: labels use an asterisk and no visible text says what it means. One
 *   gap per form, on its first asterisk.
 *
 * Single-field forms (a search box, a newsletter sign-up) are left alone.
 */
export function findRequiredCueGaps(form: RequiredCueForm): RequiredCueGap[] {
  const units = form.units;
  if (units.length < 2) return [];
  const cues = units.map((u) => requiredCueIn(u.visibleLabel));
  const gaps: RequiredCueGap[] = [];

  if (!form.asteriskExplained) {
    const starred = cues.flatMap((c, i) => (c === 'asterisk' ? [i] : []));
    if (starred.length) {
      gaps.push({ index: starred[0]!, reason: 'asterisk-unexplained', count: starred.length });
    }
  }

  if (!form.allRequiredNote && !form.colourNote) {
    units.forEach((u, i) => {
      if (!u.required || !u.fillable || cues[i]) return;
      const mixed = units.some(
        (other, j) =>
          j !== i &&
          (cues[j] !== null ||
            (other.fillable && !other.required && !isOptionalLabel(other.visibleLabel))),
      );
      if (mixed) gaps.push({ index: i, reason: 'no-cue' });
    });
  }
  return gaps;
}
