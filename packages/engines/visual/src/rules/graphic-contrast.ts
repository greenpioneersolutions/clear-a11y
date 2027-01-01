import type { RuleMeta } from '@clear-a11y/core';
import { NON_TEXT_CONTRAST_THRESHOLD } from '../lib/color.js';
import type { GraphicMeasure } from '../lib/graphics.js';

export const graphicContrastRule: RuleMeta = {
  id: 'visual/graphic-contrast',
  engine: 'engine-visual',
  wcag: ['1.4.11'],
  tier: 'needs-review',
  title: 'Informative graphic has low contrast',
  description:
    'A graphic with an accessible name (an inline SVG icon or chart, a small SVG icon shown with <img>, or an element with role="img") has no part that reaches 3:1 contrast against the colors next to it, measured on the real pixels. SC 1.4.11 asks 3:1 for the parts of a graphic that people need to understand the content. Whether this graphic is needed is a human call, so it is asked as a question. People with low vision may not see the icon or chart at all.',
  fix: 'Draw the parts of the graphic people need (the icon shape, the chart lines or bars) in a color with at least 3:1 contrast against the background next to them, or put the same information in text next to the graphic.',
};

/** Graphic pixels needed before the measurement counts: fewer is noise or an empty graphic. */
export const MIN_GRAPHIC_SAMPLES = 20;

/**
 * Pure analysis for visual/graphic-contrast (#194 item 4): true when enough of the graphic was
 * measured and even its strongest part (`strongest`: the contrast its 10 strongest pixels, or one
 * in a thousand, reach, so a map pin counts and a few edge pixels don't) stays under 3:1 against
 * what is behind it. A graphic with one strong part and other faint parts is not reported: which
 * parts are needed is for a person to judge.
 */
export function detectGraphicContrast(m: Pick<GraphicMeasure, 'samples' | 'strongest'>): boolean {
  return m.samples >= MIN_GRAPHIC_SAMPLES && m.strongest < NON_TEXT_CONTRAST_THRESHOLD;
}
