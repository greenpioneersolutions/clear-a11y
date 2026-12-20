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
 * Where a sighted user looks for a control's label. `field`: before it on the same line (to its
 * left, or to its right on a right-to-left page) or just above it. `choice` (a checkbox, radio or
 * switch): the same places, plus after it on the same line, where its label usually sits.
 */
export type LabelPlace = 'field' | 'choice';

/**
 * The visible text that sits where a sighted user looks for a control's label (see `LabelPlace`),
 * including a floating label that overlaps its top edge, or undefined. When several qualify, the
 * nearest one. Text below the control is never its label.
 */
export function findTextBeside<T extends Box>(
  field: Box,
  texts: readonly T[],
  rtl = false,
  place: LabelPlace = 'field',
): T | undefined {
  const top = field.y;
  const bottom = field.y + field.height;
  const left = field.x;
  const right = field.x + field.width;
  let best: T | undefined;
  let bestDistance = Infinity;
  for (const t of texts) {
    const tRight = t.x + t.width;
    const tBottom = t.y + t.height;
    const sameLine = t.y < bottom && tBottom > top;
    const onLeft = tRight <= left + 2 && tRight >= left - LABEL_LEFT_GAP;
    const onRight = t.x >= right - 2 && t.x <= right + LABEL_LEFT_GAP;
    const before = rtl ? onRight : onLeft;
    const after = rtl ? onLeft : onRight;
    const overColumn = t.x < right + 8 && tRight > left - 8;
    // Starts above the field and ends no lower than its middle (a floating label on the border).
    const above =
      t.y < top && tBottom <= top + field.height / 2 && tBottom >= top - LABEL_ABOVE_GAP;
    const beside = sameLine && (before || (place === 'choice' && after));
    if (!beside && !(above && overColumn)) continue;
    const distance = beside
      ? Math.min(Math.abs(left - tRight), Math.abs(t.x - right))
      : top - tBottom;
    if (distance < bestDistance) {
      best = t;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * True when some visible text sits where a sighted user looks for a control's label (see
 * `findTextBeside`). For a menu or a text field, text after it or below it is not a label.
 */
export function hasTextBeside(
  field: Box,
  texts: readonly Box[],
  rtl = false,
  place: LabelPlace = 'field',
): boolean {
  return findTextBeside(field, texts, rtl, place) !== undefined;
}

/** Which label places a control's role has (see `LabelPlace`). */
export function labelPlaceFor(role: string): LabelPlace {
  return role === 'checkbox' || role === 'radio' || role === 'switch' ? 'choice' : 'field';
}

/** A button near a field, with the text it shows (or its name, for an icon button). */
export interface NearbyButton extends Box {
  name: string;
}

/** How far after a field (or below it) a button may start and still be read as part of it. */
export const BUTTON_GAP = 32;

/**
 * Button text that names what a single field takes (technique G167): "Search", "Find a store",
 * "Look up", "Apply code", "Track parcel". Buttons that name only the action ("Go", "Submit",
 * "Send", "Subscribe", "Sign up") don't say what to enter: an email field with a "Subscribe" button
 * still needs its own label.
 */
const PURPOSE =
  /^(search|find|look ?up|apply (a |the |your )?(code|coupon|voucher|promo(tion)? code|discount code|gift card)|redeem (a |the |your )?(code|voucher|gift card)|track (my |your |an? )?(order|parcel|package|delivery|shipment)|check (a |your )?(postcode|zip code|availability))\b/i;

/** True when a button's text names what its field takes (G167), not just an action like "Go". */
export function namesFieldPurpose(buttonName: string): boolean {
  return PURPOSE.test(buttonName.replace(/\s+/g, ' ').trim());
}

export interface AdjacentButtonInput {
  field: Box;
  /** Buttons near the field (the engine reads a window around it). */
  buttons: readonly NearbyButton[];
  /** The field's text direction is right-to-left (its button sits to its left). */
  rtl: boolean;
  /** The field is the only text field in its form (or its own container when it has no form). */
  onlyField: boolean;
}

/**
 * Pure check for the G167 exception (3.3.2): a single text field whose neighbor is a button whose
 * text names what the field takes ("Search", "Apply code") is labelled for sighted users by that
 * button. Returns the button's text, or undefined. The button must touch the field's line: just
 * after it (inside its end too, an icon button drawn over the field) or just below it.
 */
export function labelledByAdjacentButton(input: AdjacentButtonInput): string | undefined {
  if (!input.onlyField) return undefined;
  const { field, rtl } = input;
  const top = field.y;
  const bottom = field.y + field.height;
  const left = field.x;
  const right = field.x + field.width;
  const button = input.buttons.find((b) => {
    if (!namesFieldPurpose(b.name)) return false;
    const bRight = b.x + b.width;
    const bBottom = b.y + b.height;
    const overlap = Math.min(bottom, bBottom) - Math.max(top, b.y);
    const sameLine = overlap >= Math.min(field.height, b.height) / 2;
    const after = rtl
      ? bRight <= left + field.width / 2 && bRight >= left - BUTTON_GAP
      : b.x >= left + field.width / 2 && b.x <= right + BUTTON_GAP;
    const below =
      b.y >= bottom - 2 && b.y <= bottom + BUTTON_GAP / 2 && b.x < right && bRight > left;
    return (sameLine && after) || below;
  });
  return button?.name.replace(/\s+/g, ' ').trim();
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
