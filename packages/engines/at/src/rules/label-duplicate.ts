import type { RuleMeta } from '@clear-a11y/core';
import { normalizeLabel } from '../lib/input-purpose-words.js';

export const labelDuplicateRule: RuleMeta = {
  id: 'at/label-duplicate',
  engine: 'engine-at',
  wcag: ['2.4.6'],
  tier: 'needs-review',
  title: 'Fields in one form share a label',
  description:
    'Two or more fields in one form have the same label ("Name" and "Name", "Street" and "Street"), and nothing on screen tells them apart: no named <fieldset> or group, no different heading above them shown on screen, no different table row. A screen reader user who lists the form fields hears the same name twice, and a voice control user who says "click Name" is shown numbers. Whether the layout makes the difference clear is a judgment call, so a person decides.',
  fix: 'Name what sets the fields apart. Wrap each set in a <fieldset> with a <legend> ("Shipping address", "Billing address"), or say it in the label ("Billing street"). A heading moved off screen only helps people who navigate by heading.',
};

/** A text field or menu, as the page shows it and as a screen reader names it. */
export interface LabelledField {
  selector: string;
  /** The accessible name from a <label>, aria-labelledby or aria-label. */
  label: string;
  /** Index of its form in the page, or -1 outside any form. */
  form: number;
  /** Names of the named groups it is in (fieldset legends, named role=group), outermost first. */
  groups: readonly string[];
  /** Text of the nearest heading before it that is shown on screen, or '' when none. */
  heading: string;
  /** For a field in a table row: the row's header or first cell text. */
  row?: string;
  /** Text of the nearest heading before it even when it is moved off screen or clipped (for the fix). */
  anyHeading?: string;
}

export interface DuplicateLabelSet<T extends LabelledField = LabelledField> {
  /** The shared label, as the first field spells it. */
  label: string;
  fields: T[];
}

const key = (s: string) => normalizeLabel(s);

/** The label without trailing spaces, colons and asterisks ("Name: *" -> "Name"). No regex: labels are page content. */
export function trimLabelEnd(s: string): string {
  let end = s.length;
  while (end > 0 && ' \t\n\r:*'.includes(s.charAt(end - 1))) end--;
  return s.slice(0, end).trim();
}

/**
 * Pure analysis for at/label-duplicate: fields in one form whose labels are the same after
 * normalising (case, accents, "*", ":", "(optional)"), and whose context is the same too. The
 * context is everything a person can use to tell them apart: the names of their groups, the
 * heading shown above them and their table row. "Street" under "Shipping" and "Street" under
 * "Billing" differ in context, so they pass. Labels with no letters or digits are left to
 * at/label-no-text.
 */
export function findDuplicateLabels<T extends LabelledField>(
  fields: readonly T[],
): DuplicateLabelSet<T>[] {
  const sets = new Map<string, T[]>();
  for (const f of fields) {
    const label = key(f.label);
    if (!/[\p{L}\p{N}]/u.test(label)) continue;
    const context = [...f.groups.map(key), key(f.row ?? ''), key(f.heading)].join('\u0001');
    const k = `${f.form}\u0000${label}\u0000${context}`;
    sets.set(k, [...(sets.get(k) ?? []), f]);
  }
  return [...sets.values()]
    .filter((s) => s.length >= 2)
    .map((s) => ({ label: s[0]!.label, fields: s }));
}

/**
 * A fix that fits the page. When the fields sit under different headings that are not shown
 * (the ACT "off-screen heading" case), those headings already say what sets them apart: put
 * them in a <legend> or the label. Otherwise, suggest the general fix.
 */
export function duplicateLabelFix(set: DuplicateLabelSet): string {
  const label = trimLabelEnd(set.label);
  const hidden = [
    ...new Set(set.fields.map((f) => (f.anyHeading ?? '').trim()).filter(Boolean)),
  ].slice(0, 3);
  if (hidden.length >= 2) {
    const names = hidden.map((h) => `"${h}"`).join(', ');
    return `The headings before these fields (${names}) say what sets them apart but are not shown. Wrap each set of fields in a <fieldset> with that text as its visible <legend>, or put it in the label ("${hidden[0]} ${label.toLowerCase()}").`;
  }
  return `Say what sets the "${label}" fields apart: wrap each set in a <fieldset> with a <legend> that names it, or put the difference in the label ("Billing ${label.toLowerCase()}").`;
}
