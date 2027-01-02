import type { RuleMeta } from '@clear-a11y/core';
import { NON_TEXT_CONTRAST_THRESHOLD } from '../lib/color.js';
import type { Rgba } from '../lib/color.js';
import type { PartKind } from '../lib/graphic-parts.js';
import type { GraphicMeasure } from '../lib/graphics.js';

export const graphicContrastRule: RuleMeta = {
  id: 'visual/graphic-contrast',
  engine: 'engine-visual',
  wcag: ['1.4.11'],
  tier: 'needs-review',
  title: 'Informative graphic has low contrast',
  description:
    'A graphic with an accessible name (an inline SVG icon or chart, a small SVG icon shown with <img>, an element with role="img", an image or canvas named as a chart, or the icon of an icon-only link) has no part that reaches 3:1 contrast against the colors next to it, or a chart has a part drawn in one colour, such as a data line, that stays under 3:1 while other parts reach it. Measured on the real pixels. SC 1.4.11 asks 3:1 for the parts of a graphic that people need to understand the content. Whether the graphic or the part is needed is a human call, so it is asked as a question. People with low vision may not see the icon, the chart or the faint part.',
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

/** One part of a chart measured on its own (#562): shapes or pixels drawn in one colour. */
export interface PartMeasure {
  /** `#rrggbb` of the colour it is drawn in. */
  color: string;
  /** What people see it as; `color` for a raster chart, read colour by colour. */
  kind: PartKind | 'color';
  /** SVG shapes in the part (0 for a raster chart). */
  shapes: number;
  /** The contrast the part reaches against the colors next to it. */
  ratio: number;
  /** Pixels measured. */
  pixels: number;
  /** Its exact main colour, and a sample of what is behind it, for a colour suggestion. */
  main?: Rgba;
  behind: Rgba[];
}

/**
 * Pure analysis for the part measurement (#562): the faintest part, measured on enough pixels
 * (`MIN_GRAPHIC_SAMPLES`), that stays under 3:1. Undefined when every part reaches 3:1. Called only
 * for a graphic whose strongest part reaches 3:1 as a whole, after gridlines, axes, backgrounds and
 * other guides were left out, so the part is likely data; a person still decides whether it is
 * needed, so the finding stays `needs-review`.
 */
export function detectFaintPart(parts: readonly PartMeasure[]): PartMeasure | undefined {
  return parts
    .filter((p) => p.pixels >= MIN_GRAPHIC_SAMPLES && p.ratio < NON_TEXT_CONTRAST_THRESHOLD)
    .reduce<PartMeasure | undefined>(
      (min, p) => (!min || p.ratio < min.ratio ? p : min),
      undefined,
    );
}
