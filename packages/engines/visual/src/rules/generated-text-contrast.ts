import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { GlyphContrast } from '../lib/pixels.js';
import { detectContrastOverBackground } from './contrast-over-background.js';

export const generatedTextContrastRule: RuleMeta = {
  id: 'visual/generated-text-contrast',
  engine: 'engine-visual',
  wcag: ['1.4.3'],
  tier: 'violation',
  title: 'Low contrast text added with CSS ::before or ::after',
  description:
    'Text drawn by a CSS `::before` or `::after` rule (a "New" badge, a "Required" note, a label from `content: attr(...)`), measured on the real pixels behind its letters, has less contrast than 4.5:1 (3:1 for large text). Rules scanners skip generated text. People with low vision or in bright light cannot read it.',
  fix: 'Give the `::before` or `::after` rule a text color with a contrast ratio of at least 4.5:1 (3:1 for large text) against what is behind it, and remove any `opacity` that fades it. Text that matters is better in the HTML itself, where every user and tool gets it.',
};

/**
 * True for a label of one or two characters (a step number, a count, a check mark): most of its
 * pixels are anti-aliased edges, so its worst 10% says more about those edges than about the
 * text. Empty text (not known) is not short.
 */
export function isShortLabel(text: string): boolean {
  const length = [...text.replace(/\s/g, '')].length;
  return length > 0 && length <= 2;
}

/**
 * Pure analysis for visual/generated-text-contrast. `contrast` holds per-glyph-pixel ratios of the
 * pseudo-element's color against the real pixels behind it. `violation` when the median fails,
 * `likely` when only the worst 10% fails, as for text over a background. A short label (`text` of
 * one or two characters) is judged by its median only.
 */
export function detectGeneratedTextContrast(
  contrast: GlyphContrast | undefined,
  threshold: number,
  text = '',
): Tier | undefined {
  const tier = detectContrastOverBackground(contrast, threshold);
  return tier === 'likely' && isShortLabel(text) ? undefined : tier;
}
