import { rgbaColorFamily, type Rgba, type RuleMeta } from '@clear-a11y/core';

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
function parseRgb(color: string): Rgba | undefined {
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
 * True for the greens sites use to mark a valid answer: core's `rgbaColorFamily` (shared with
 * engine-states) says `green`, so sage greys and teal don't count. Only the `rgb()`/`rgba()` form
 * the form probe returns is read (`parseRgb`); engine-states also reads `oklch()` and other spaces.
 */
export function isGreen(color: string): boolean {
  const c = parseRgb(color);
  return c !== undefined && rgbaColorFamily(c) === 'green';
}

/**
 * True for a green (`isGreen`) or a pale green tint too light for it: green the largest channel,
 * at least 8 above the smallest, hue 75° to 165°, pale (lightness 0.85 or more) and nearly
 * opaque. Success backgrounds such as
 * Tailwind's green-50 (rgb(240, 253, 244), channels 13 apart) are tints like that. Only used to
 * recognise a success look, never to report one. The same test as engine-states' `isGreenTint`
 * (engines can't import each other; a candidate to move to `core`).
 */
export function isGreenTint(color: string): boolean {
  const c = parseRgb(color);
  if (!c) return false;
  if (rgbaColorFamily(c) === 'green') return true;
  if (c.a < 0.3) return false;
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  const chroma = max - min;
  // Pale (lightness 0.85 or more): a mid sage grey is not a success tint.
  if (max !== c.g || chroma < 8 || (max + min) / 2 / 255 < 0.85) return false;
  const hue = 60 * ((c.b - c.r) / chroma) + 120;
  return hue >= 75 && hue <= 165;
}

/**
 * Pure: the text alternatives (an image's alt, an icon's aria-label) that are on the page after
 * the submit and weren't before, with letters or digits in them. A tick image with alt "Saved" put
 * in a status region is text for people who use a screen reader, and a visible icon for everyone
 * else: the field's change is explained, so it is not an error shown only by styling.
 */
export function newTextAlternatives(before: readonly string[], after: readonly string[]): string[] {
  const seen = new Set(before.map((t) => t.trim().toLowerCase()));
  const out: string[] = [];
  for (const t of after) {
    const key = t.trim().toLowerCase();
    if (!key || seen.has(key) || !/[\p{L}\p{N}]/u.test(key)) continue;
    seen.add(key);
    out.push(t.trim());
  }
  return out;
}

/**
 * Compares two style signatures from the form probe (`border-top colour | border-bottom colour |
 * border-top width | background | box-shadow`). True when the border width is unchanged and every
 * part that changed now shows only green colours or pale green tints (`isGreenTint`): the field
 * was marked as accepted, not as wrong. Any other change (a red, a grey, a removed shadow, a
 * thicker border) is not a green-only change.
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
      return colors.length > 0 && colors.every(isGreenTint);
    })
  );
}
