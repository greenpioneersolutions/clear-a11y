import { parseColor, type RuleMeta } from '@clear-a11y/core';
import { isSuccessColor, stateColorChannels, type FieldLook } from './error-color-only.js';

export const errorNotInTextRule: RuleMeta = {
  id: 'states/error-not-in-text',
  engine: 'engine-states',
  wcag: ['3.3.1', '1.4.1'],
  tier: 'likely',
  title: 'Error shown only by colour or styling',
  description:
    'Submitting the form changes how a field looks (for example a red border) or marks it aria-invalid, but no text anywhere on the page says what is wrong. People who cannot see the colour change, and screen reader users, are not told about the error or how to fix it.',
  fix: 'Show a text message for every field in error, next to the field, and link it with aria-describedby (or aria-errormessage). Keep the colour change as an extra cue, not the only one.',
};

/** What the engine saw for one field after submitting its form. */
export interface ErrorNotInTextInput {
  /** New visible text anywhere on the page after submitting. */
  newTextOnPage: number;
  /** The field's border, background, shadow or text colour changed. */
  styleChanged: boolean;
  /** The field has focus (focus styles make style changes unreliable). */
  focused: boolean;
  ariaInvalidBefore: string | null;
  ariaInvalid: string | null;
  /** The browser blocked the submit with native validation bubbles (they are text). */
  nativeInvalid: boolean;
  /**
   * The look change only added a green and no error colour (see `turnedGreen`): the field was
   * marked as accepted, which states/valid-color-only judges, not marked as wrong.
   */
  turnedGreen?: boolean;
}

/**
 * Pure check for states/error-not-in-text: the field changed to an error look (or became
 * aria-invalid) and no text at all appeared on the page. `likely`, because a style change is a
 * strong but not certain sign of an error state. A change that only turned the field green is a
 * success look, not an error one.
 */
export function detectErrorNotInText(input: ErrorNotInTextInput): boolean {
  if (input.nativeInvalid || input.newTextOnPage > 0) return false;
  const becameInvalid = input.ariaInvalid === 'true' && input.ariaInvalidBefore !== 'true';
  return becameInvalid || (input.styleChanged && !input.focused && !input.turnedGreen);
}

/**
 * Pure: a green as `isSuccessColor` reads it, or a pale green tint too light for it: green the
 * largest channel, at least 8 above the smallest, hue 75° to 165°, pale (lightness 0.85 or
 * more) and nearly opaque. Success backgrounds such as Tailwind's green-50 (rgb(240, 253, 244),
 * channels 13 apart) are tints like that. Only used to recognise a success look, never to report
 * one. engine-at keeps the same test (engines can't import each other; a candidate for `core`).
 */
export function isGreenTint(color: string): boolean {
  if (isSuccessColor(color)) return true;
  const c = parseColor(color);
  if (!c || c.a < 0.3) return false;
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const chroma = max - min;
  // Pale (lightness 0.85 or more): a mid sage grey is not a success tint.
  if (max !== c.g || chroma < 8 || (max + min) / 2 / 255 < 0.85) return false;
  const hue = 60 * ((c.b - c.r) / chroma) + 120;
  return hue >= 75 && hue <= 165;
}

/** The colours of each channel of a field's look that can carry a state colour. */
const CHANNELS: ((l: FieldLook) => (string | null)[])[] = [
  (l) => l.borderColors,
  (l) => [l.outlineColor],
  (l) => [l.backgroundColor],
  (l) => l.shadowColors,
  (l) => [l.color],
];

/**
 * True when the look changed to a green and to no red, orange or amber: some channel of `after`
 * shows a green or a pale green tint (`isGreenTint`) it didn't show `before`. That covers a field
 * that turns green, one whose light green border turns a darker green, and one that only takes a
 * pale green background. A success look, not an error one (#200).
 */
export function turnedGreen(before: FieldLook, after: FieldLook): boolean {
  if (stateColorChannels(before, after, 'error').length > 0) return false;
  return CHANNELS.some((get) => {
    const was = get(before);
    return get(after).some((c) => c !== null && !was.includes(c) && isGreenTint(c));
  });
}
