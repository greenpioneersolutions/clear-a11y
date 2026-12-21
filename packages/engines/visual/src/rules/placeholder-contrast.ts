import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { GlyphContrast } from '../lib/pixels.js';
import { detectContrastOverBackground } from './contrast-over-background.js';

export const placeholderContrastRule: RuleMeta = {
  id: 'visual/placeholder-contrast',
  engine: 'engine-visual',
  wcag: ['1.4.3'],
  tier: 'violation',
  title: 'Low contrast placeholder text',
  description:
    "A form field's placeholder text, measured on the real pixels behind its letters, has less contrast than 4.5:1 (3:1 for large text). Rules scanners don't check placeholders. Placeholders often carry an example or a format hint, and people with low vision or in bright light can't read a faint one.",
  fix: 'Give the placeholder a darker (or, on a dark field, lighter) color in a `::placeholder` rule, with a contrast ratio of at least 4.5:1 against the field. Remove any `opacity` below 1 on `::placeholder`. Keep instructions in a visible label or hint as well: a placeholder disappears once people type.',
};

/**
 * Pure analysis for visual/placeholder-contrast. `contrast` holds per-glyph-pixel ratios of the
 * placeholder's color (with its opacity) against the real pixels behind it. `violation` when the
 * median fails, `likely` when only the worst 10% fails, as for text over a background.
 */
export function detectPlaceholderContrast(
  contrast: GlyphContrast | undefined,
  threshold: number,
): Tier | undefined {
  return detectContrastOverBackground(contrast, threshold);
}
