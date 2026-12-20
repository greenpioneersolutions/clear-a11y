import type { RuleMeta, Tier } from '@clear-a11y/core';
import { effectiveGrowth, type FontMeasure, type TextSizeSample } from '../lib/text-size.js';

export const textNotResizableRule: RuleMeta = {
  id: 'visual/text-not-resizable',
  engine: 'engine-visual',
  wcag: ['1.4.4'],
  tier: 'violation',
  title: "Text that doesn't grow when zoomed",
  description:
    "Text sized with the viewport (vw, vh, vmin, vmax) gets smaller in CSS pixels as the browser zooms in, so zooming to 200% leaves it the same size on screen, and a larger default text size doesn't change it either (WCAG failure F94). People with low vision can't make it bigger.",
  fix: 'Size text in rem or em, not in viewport units. A viewport part in fluid type (calc or clamp with vw) shrinks as people zoom in, so keep it small and check that the text still doubles at 200% zoom.',
};

/** Asked when the text grows, but not to 200%, with every method the engine tried. */
export const TEXT_NOT_RESIZABLE_QUESTION =
  'This text grows when the page is zoomed, but not to twice its size (it gets a smaller font size at narrow widths, or is partly sized with the viewport). Can people still make it twice as large, for example by zooming further, without losing content?';

/** Text that reaches this growth with some method passes (200%, less rounding). */
export const TARGET_GROWTH = 1.95;
/** Below this growth with every method the text effectively doesn't grow (F94). */
export const NO_GROWTH = 1.2;

export interface TextNotResizable {
  base: FontMeasure;
  /** Growth with each method, in the order of the samples (absent where it wasn't measured). */
  growth: { method: TextSizeSample['method']; layout: string; fontSize: number; growth: number }[];
  /** The largest growth any method reached. */
  best: number;
  tier: Tier;
}

/**
 * Pure analysis for visual/text-not-resizable (SC 1.4.4, failure F94). For each text element
 * measured at the baseline, the effective on-screen growth with every sample: zoom layouts (the
 * CSS size times the zoom factor) and a doubled default text size. Text reaches 200% when any
 * method gets it there (F94's test procedure accepts any method).
 *
 * - `violation`: it stays under 120% with every method, and at least two zoom levels were
 *   measured, so zooming further doesn't help either. That is text sized with the viewport.
 * - `needs-review`: it grows, but no method got it to 200% (a smaller size at a narrow
 *   breakpoint, or fluid type with a small rem part). More zoom may still get there.
 *
 * Elements missing from every zoom sample are skipped (the page hid them in the narrow layout).
 * An element whose measured ancestor is reported is left out: the ancestor's finding covers it.
 */
export function detectTextNotResizable(
  base: readonly FontMeasure[],
  samples: readonly TextSizeSample[],
): TextNotResizable[] {
  const bySample = samples.map((s) => ({ s, map: new Map(s.fonts.map((f) => [f.id, f])) }));
  const zoomCount = samples.filter((s) => s.method === 'zoom').length;
  const out: TextNotResizable[] = [];
  const flagged = new Set<number>();
  for (const b of base) {
    if (!(b.fontSize > 0)) continue;
    const growth: TextNotResizable['growth'] = [];
    let zoomSeen = 0;
    for (const { s, map } of bySample) {
      const a = map.get(b.id);
      if (!a) continue;
      if (s.method === 'zoom') zoomSeen++;
      growth.push({
        method: s.method,
        layout: s.layout,
        fontSize: a.fontSize,
        growth: effectiveGrowth(b.fontSize, a.fontSize, s.scale),
      });
    }
    if (!zoomSeen) continue;
    const best = Math.max(...growth.map((g) => g.growth));
    if (best >= TARGET_GROWTH) continue;
    if (b.parent !== undefined && flagged.has(b.parent)) {
      flagged.add(b.id);
      continue;
    }
    const measuredEverywhere = growth.length === samples.length;
    const tier: Tier =
      best < NO_GROWTH && zoomCount >= 2 && measuredEverywhere ? 'violation' : 'needs-review';
    flagged.add(b.id);
    out.push({ base: b, growth, best, tier });
  }
  return out;
}
