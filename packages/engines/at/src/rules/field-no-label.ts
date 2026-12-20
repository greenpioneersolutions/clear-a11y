import type { RuleMeta } from '@clear-a11y/core';

export const fieldNoLabelRule: RuleMeta = {
  id: 'at/field-no-label',
  engine: 'engine-at',
  wcag: ['3.3.2'],
  tier: 'likely',
  title: 'Field with no label and no text beside it',
  description:
    'A text field, checkbox, radio button or switch has no accessible name and no visible text where its label would sit: before it or just above it, or, for a checkbox or radio button, right next to it. Nobody is told what to enter or what the choice means. Screen readers announce only "edit text" or "checkbox"; sighted users have to guess from the layout.',
  fix: 'Add a visible <label for="..."> next to the field (after a checkbox or radio button). If a single field sits next to a button that says what it takes ("Search"), give the field the same name with aria-label or aria-labelledby.',
};

/** Roles of controls a person fills in or ticks; menus (`<select>`) are `at/placeholder-only-label`. */
const FIELD_ROLES = new Set([
  'textbox',
  'searchbox',
  'spinbutton',
  'combobox',
  'checkbox',
  'radio',
  'switch',
]);

export interface FieldNoLabelInput {
  /** Role in the accessibility tree. */
  role: string;
  /** Lower-case tag name of the element. */
  tag: string;
  /** Where the accessible name came from (see `nameSourceOf`); `none` when it has none. */
  nameSource: string;
  /** The control is disabled: nobody fills it in, so it needs no instructions. */
  disabled: boolean;
  /** Visible text where its label would sit (see `hasTextBeside` with `labelPlaceFor(role)`). */
  textBeside: boolean;
  /** Text of a button that names what the field takes (G167; see `labelledByAdjacentButton`). */
  adjacentButton?: string;
}

/**
 * Pure analysis for at/field-no-label (3.3.2): a control with no accessible name and no visible
 * text where its label sits. A field with visible text beside it is labelled for sighted users;
 * its missing name is axe's `label` (4.1.2), and a hint that isn't linked is
 * `at/hint-not-associated`. A single field next to a button that names what it takes ("Search")
 * meets 3.3.2 through G167. A `<select>` is left to `at/placeholder-only-label`, which reports
 * the option it shows as its only label.
 */
export function detectFieldNoLabel(input: FieldNoLabelInput): boolean {
  return (
    FIELD_ROLES.has(input.role) &&
    input.tag !== 'select' &&
    input.nameSource === 'none' &&
    !input.disabled &&
    !input.textBeside &&
    !input.adjacentButton
  );
}
