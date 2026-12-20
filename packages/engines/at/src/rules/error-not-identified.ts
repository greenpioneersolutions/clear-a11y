import type { RuleMeta } from '@clear-a11y/core';

export const errorNotIdentifiedRule: RuleMeta = {
  id: 'at/error-not-identified',
  engine: 'engine-at',
  wcag: ['3.3.1'],
  tier: 'violation',
  title: 'Error not identified in text',
  description:
    'After a failed submit, a field is marked as invalid only visually (for example a red border) or only with aria-invalid, and no text anywhere says what is wrong. People who cannot see the color change, and screen reader users, are not told which field failed or why.',
  fix: 'Show a text message next to the field that names the problem ("Enter your email address"), link it with aria-describedby, and set aria-invalid="true" on the field.',
};

/** How one field changed when the form was submitted. */
export interface FieldChange {
  selector: string;
  invalidBefore: boolean;
  invalidAfter: boolean;
  /** Border, background or shadow changed (measured only on fields that do not have focus). */
  styleChanged: boolean;
  /**
   * The style change only turned the field green (see `turnedGreenOnly`): a success look, not an
   * error mark, so it does not count as "marked invalid".
   */
  turnedGreen?: boolean;
}

export interface ErrorNotIdentifiedInput {
  fields: readonly FieldChange[];
  /** Any readable text appeared or changed anywhere on the page (including live regions). */
  newText: boolean;
  /** The field's accessible name or description changed (e.g. a new aria-describedby). */
  describedChange?: boolean;
}

/** Pure analysis for at/error-not-identified: fields flagged invalid with no text explaining it. */
export function detectErrorNotIdentified(input: ErrorNotIdentifiedInput): FieldChange[] {
  if (input.newText || input.describedChange) return [];
  return input.fields.filter(
    (f) => (f.invalidAfter && !f.invalidBefore) || (f.styleChanged && !f.turnedGreen),
  );
}

/** Parses a computed `rgb()`/`rgba()` colour (the form browsers return). Other forms: undefined. */
function parseRgb(color: string): { r: number; g: number; b: number; a: number } | undefined {
  const inner = /^rgba?\(([^)]*)\)$/.exec(color.trim())?.[1];
  if (inner === undefined) return undefined;
  const parts = inner
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return undefined;
  const [r, g, b, a = 1] = parts as [number, number, number, number?];
  return { r, g, b, a };
}

/**
 * True for the greens sites use to mark a valid answer: hue 75° to 165°, green the largest channel,
 * HSL saturation 0.25 or more and channels at least 24 apart, so sage greys and teal don't count.
 * The same thresholds as engine-states' `colorFamily` (engines can't import each other).
 */
export function isGreen(color: string): boolean {
  const c = parseRgb(color);
  if (!c || c.a < 0.3) return false;
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const chroma = max - min;
  if (max !== c.g || chroma < 24) return false;
  const hue = 60 * ((c.b - c.r) / chroma) + 120;
  const light = (max + min) / 2 / 255;
  const saturation = chroma / 255 / (1 - Math.abs(2 * light - 1) || 1);
  return hue >= 75 && hue <= 165 && saturation >= 0.25;
}

/**
 * Compares two style signatures from the form probe (`border-top colour | border-bottom colour |
 * border-top width | background | box-shadow`). True when the border width is unchanged and every
 * part that changed now shows only green colours: the field was marked as accepted, not as wrong.
 * Any other change (a red, a grey, a removed shadow, a thicker border) is not a green-only change.
 */
export function turnedGreenOnly(before: string, after: string): boolean {
  const b = before.split('|');
  const a = after.split('|');
  if (a.length !== b.length || a[2] !== b[2]) return false;
  const changed = a.filter((part, i) => part !== b[i]);
  return (
    changed.length > 0 &&
    changed.every((part) => {
      const colors = part.match(/rgba?\([^)]*\)/g) ?? [];
      return colors.length > 0 && colors.every(isGreen);
    })
  );
}
