import type { RuleMeta } from '@clear-a11y/core';

export const placeholderOnlyLabelRule: RuleMeta = {
  id: 'at/placeholder-only-label',
  engine: 'engine-at',
  wcag: ['3.3.2', '1.3.1', '4.1.2'],
  tier: 'likely',
  title: 'Placeholder used as the only label',
  description:
    'A form field has no label; its placeholder text, or for a menu (<select>) the option it shows, is the only hint. The placeholder disappears as soon as someone types and the option is replaced as soon as someone picks another; placeholders are often low contrast and not reliably read by every screen reader. People with memory or attention difficulties lose track of what the field was for.',
  fix: 'Add a visible <label for="..."> (or wrap the field in a <label>). Keep the placeholder only for an example format, if at all, and don\'t rely on a menu\'s first option to say what it is for.',
};

const TEXT_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);

export interface PlaceholderOnlyLabelInput {
  /** Role in the accessibility tree. */
  role: string;
  /** Where the accessible name came from (see `nameSourceOf`). */
  nameSource: string;
}

/** Pure analysis for at/placeholder-only-label: a text field whose accessible name comes from its placeholder. */
export function detectPlaceholderOnlyLabel(input: PlaceholderOnlyLabelInput): boolean {
  return TEXT_ROLES.has(input.role) && input.nameSource === 'placeholder';
}

/** A box on the page, in CSS pixels (as `getBoundingClientRect` returns it). */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How far left of a field a label may end: wide enough for a label column in a form table. */
export const LABEL_LEFT_GAP = 320;
/** How far above a field a label may end: about two lines of text. */
export const LABEL_ABOVE_GAP = 48;

/**
 * True when some visible text sits where a sighted user looks for a field's label: before it on
 * the same line (to its left, or to its right on a right-to-left page), or just above it,
 * including a floating label that overlaps its top edge. Text after the field or below it is not
 * a label for a menu.
 */
export function hasTextBeside(field: Box, texts: readonly Box[], rtl = false): boolean {
  const top = field.y;
  const bottom = field.y + field.height;
  const left = field.x;
  const right = field.x + field.width;
  return texts.some((t) => {
    const tRight = t.x + t.width;
    const tBottom = t.y + t.height;
    const sameLine = t.y < bottom && tBottom > top;
    const before = rtl
      ? t.x >= right - 2 && t.x <= right + LABEL_LEFT_GAP
      : tRight <= left + 2 && tRight >= left - LABEL_LEFT_GAP;
    const overColumn = t.x < right + 8 && tRight > left - 8;
    // Starts above the field and ends no lower than its middle (a floating label on the border).
    const above =
      t.y < top && tBottom <= top + field.height / 2 && tBottom >= top - LABEL_ABOVE_GAP;
    return (sameLine && before) || (above && overColumn);
  });
}

export interface SelectOptionOnlyLabelInput {
  /** Lower-case tag name of the element. */
  tag: string;
  /** Where the accessible name came from (see `nameSourceOf`); `none` when it has none. */
  nameSource: string;
  /** Visible text to the left of or just above the field (see `hasTextBeside`). */
  textBeside: boolean;
}

/**
 * Pure analysis for at/placeholder-only-label on menus: a `<select>` with no accessible name and
 * no visible text beside it. The option it shows is then the only thing that says what it is for,
 * and that changes as soon as someone picks another (3.3.2). A select with visible text next to it
 * is labelled for sighted users; its missing name is axe's `select-name` (4.1.2), not this rule.
 */
export function detectSelectOptionOnlyLabel(input: SelectOptionOnlyLabelInput): boolean {
  return input.tag === 'select' && input.nameSource === 'none' && !input.textBeside;
}
