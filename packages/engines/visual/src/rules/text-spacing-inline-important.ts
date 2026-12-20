import type { RuleMeta } from '@clear-a11y/core';

export const textSpacingInlineImportantRule: RuleMeta = {
  id: 'visual/text-spacing-inline-important',
  engine: 'engine-visual',
  wcag: ['1.4.12'],
  tier: 'likely',
  title: 'Tight text spacing locked with an inline !important',
  description:
    "An element's style attribute sets letter-spacing, word-spacing or line-height below the WCAG 1.4.12 minimums with !important. Text-spacing bookmarklets and browser extensions can't override an inline !important value, so people with dyslexia or low vision who need more space can't get it on that text.",
  fix: 'Remove !important from the spacing in the style attribute, or set a value that meets the minimum: letter-spacing at least 0.12em, word-spacing at least 0.16em, line-height at least 1.5. Better still, move the spacing into a style sheet.',
};

/** The spacing properties a style attribute can lock (W3C ACT rules 24afc2, 9e45ec and 78fd32). */
export type SpacingProperty = 'letter-spacing' | 'word-spacing' | 'line-height';

/** WCAG 1.4.12 minimums, as multiples of the font size. */
export const SPACING_MINIMUMS: Record<SpacingProperty, number> = {
  'letter-spacing': 0.12,
  'word-spacing': 0.16,
  'line-height': 1.5,
};

/**
 * One spacing property that an element's style attribute declares with `!important`, measured in
 * the page before any spacing override is applied.
 */
export interface InlineSpacingMeasure {
  /** Stable per-page element id (from the in-page probe). */
  id: number;
  selector: string;
  property: SpacingProperty;
  /** The value as declared in the style attribute, for example `20px` or `0.1em`. */
  declared: string;
  /** Computed font size in px. */
  fontSize: number;
  /**
   * The used value in px: `normal` letter and word spacing are 0, and a `normal` line height is
   * the distance between the element's lines of text.
   */
  used: number;
  /** Lines of the element's own text. */
  lines: number;
}

export interface InlineSpacingFailure {
  property: SpacingProperty;
  declared: string;
  /** Used value in px. */
  used: number;
  /** The minimum in px for this element's font size. */
  required: number;
}

export interface InlineSpacingResult {
  id: number;
  selector: string;
  fontSize: number;
  failures: InlineSpacingFailure[];
}

/** Rounding and sub-pixel noise in computed values (0.12em of 16px is 1.92px exactly). */
const EPSILON = 0.05;

/**
 * Pure analysis for visual/text-spacing-inline-important, after W3C ACT rules 24afc2 (letter
 * spacing), 9e45ec (word spacing) and 78fd32 (line height). The probe only measures elements with
 * visible text of their own whose style attribute declares the property with `!important`; an
 * element that passes its tight value on only to children that set their own (ACT Passed Example 6)
 * has no text of its own and is not measured. Line height only matters when the text wraps onto
 * more than one line.
 *
 * Returns one result per element, with every property below its minimum.
 */
export function detectTextSpacingInlineImportant(
  measures: readonly InlineSpacingMeasure[],
): InlineSpacingResult[] {
  const byElement = new Map<number, InlineSpacingResult>();
  for (const m of measures) {
    if (!(m.fontSize > 0) || !Number.isFinite(m.used)) continue;
    if (m.property === 'line-height' && m.lines < 2) continue;
    const required = SPACING_MINIMUMS[m.property] * m.fontSize;
    if (m.used >= required - EPSILON) continue;
    const r = byElement.get(m.id) ?? {
      id: m.id,
      selector: m.selector,
      fontSize: m.fontSize,
      failures: [],
    };
    r.failures.push({ property: m.property, declared: m.declared, used: m.used, required });
    byElement.set(m.id, r);
  }
  return [...byElement.values()];
}
