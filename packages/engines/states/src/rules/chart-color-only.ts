import type { RuleMeta, Tier } from '@clear-a11y/core';
import { opaque } from '../lib/color-cues.js';
import { linesTellApart, type CanvasStroke } from '../lib/canvas-strokes.js';
import { grayscaleTest, type GrayscaleTest } from '../lib/grayscale.js';

export const chartColorOnlyRule: RuleMeta = {
  id: 'states/chart-color-only',
  engine: 'engine-states',
  wcag: ['1.4.1'],
  tier: 'likely',
  title: 'Chart series told apart only by colour',
  description:
    'A chart draws two or more series (lines, bars, points or slices) that look the same except for their colour: same shape, same line style, same markers, no pattern and no label on the series. In grayscale their colours look alike (under 3:1 apart), and a legend, if there is one, keys them only by coloured swatches. People who cannot tell the colours apart cannot tell which series is which. SVG charts and bar charts built from HTML elements are read from their markup; charts drawn on a canvas are read from their pixels and the line styles the page drew with, and always left to a person.',
  fix: 'Give each series a cue besides colour (WCAG technique G111): a different line style (solid, dashed, dotted), a different marker shape on the points, or a pattern fill on bars and slices, and use the same cue in the legend. Or label each series directly, at the end of its line or on its bars. Colours 3:1 or more apart in lightness also count as a cue.',
};

/** What a series is drawn with. */
export type MarkKind = 'line' | 'bar' | 'point' | 'area';

/** One series of an SVG chart: the marks that share one look and one colour. */
export interface ChartSeries {
  kind: MarkKind;
  /** The colour that paints it: the stroke of a line, the fill of a bar, point or area. */
  color: string;
  /**
   * Everything about its look except colour (line style, stroke width, marker and symbol shapes,
   * size, opacity), as a key: two series with the same key differ only by colour.
   */
  look: string;
  /** Painted with a pattern or gradient (`url(#...)`): a cue besides colour (G111). */
  pattern: boolean;
  /** A text label with letters sits next to it (at the end of a line, on a bar or slice). */
  labelled: boolean;
  /** How many marks it has. */
  marks: number;
}

/** One key of a legend: a swatch and its text. */
export interface LegendKey {
  /** The swatch colour. */
  color: string;
  /** The swatch's shape, size and line style as a key (not its colour). */
  look: string;
  text: string;
}

export interface ChartColorOnlyInput {
  /** The series of an SVG chart, or the bars of a chart built from HTML elements. */
  series: ChartSeries[];
  /** The legend next to the chart (in the SVG or in HTML around it), if any. */
  legend: LegendKey[];
  /** A data table sits next to the chart, in the same figure or right after it. */
  table: boolean;
  /** The chart's name or class says it is a chart, or it has axis text. */
  chartLike: boolean;
}

export interface ChartColorOnlyHit {
  tier: Tier;
  kind: MarkKind;
  /** The colours of the series that only colour tells apart and that look alike in grayscale. */
  colors: string[];
  grayscale: GrayscaleTest;
  /** `swatch-only`: legend keys for these series that differ only by colour; `none`: no keys. */
  legend: 'swatch-only' | 'other' | 'none';
  /** The legend texts that go with the colours, where a key matches. */
  keys: string[];
  /** How many series of the group carry a direct label (the rest don't). */
  labelled: number;
  table: boolean;
}

/** Two CSS colours that paint the same (each channel within 12 over white). */
export function sameColor(a: string, b: string): boolean {
  const x = opaque(a);
  const y = opaque(b);
  if (!x || !y) return false;
  return Math.max(Math.abs(x.r - y.r), Math.abs(x.g - y.g), Math.abs(x.b - y.b)) <= 12;
}

const KIND_ORDER: MarkKind[] = ['line', 'area', 'bar', 'point'];

/**
 * Pure check for states/chart-color-only (G111 is the fix), for charts whose marks the engine can
 * read: SVG charts, and bar charts built from HTML elements (their bars are `bar` series, with
 * their corners, outline, opacity and background image as the look). The series of one
 * chart are grouped by kind and look. A group whose series differ only by colour is a candidate.
 * Series with a direct label are taken out (people can tell them by their label); the rest must
 * stay 3:1 or more apart in grayscale (Understanding 1.4.1 counts that lightness difference as a cue
 * that isn't colour). Reported when two or more unlabelled series look alike in grayscale:
 *
 * - `likely` when a legend keys those series with swatches that differ only by colour, no series
 *   of the group has a label, and no data table sits next to the chart;
 * - `needs-review` otherwise: some series are labelled, a table carries the values, the legend
 *   keys differ in shape, or there is no legend at all and a person must judge what the colours
 *   mean.
 *
 * Without a legend, only lines in something that looks like a chart are reported: bars, points
 * and areas of many colours with no legend are usually decoration, or categories named on an axis.
 */
export function detectChartColorOnly(input: ChartColorOnlyInput): ChartColorOnlyHit | undefined {
  const groups = new Map<string, ChartSeries[]>();
  for (const s of input.series) {
    if (s.pattern || s.marks === 0) continue;
    const key = `${s.kind}|${s.look}`;
    const list = groups.get(key) ?? [];
    if (!list.some((o) => sameColor(o.color, s.color))) list.push(s);
    groups.set(key, list);
  }
  let best: ChartColorOnlyHit | undefined;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const kind = list[0]!.kind;
    const unlabelled = list.filter((s) => !s.labelled);
    const test = grayscaleTest(unlabelled.map((s) => s.color));
    if (!test || test.survives) continue;
    const colors = [...new Set(test.collapsed.flatMap((p) => [p.a, p.b]))];
    const matched = colors.flatMap((c) => {
      const key = input.legend.find((k) => sameColor(k.color, c));
      return key ? [key] : [];
    });
    const legend: ChartColorOnlyHit['legend'] =
      matched.length < 2
        ? 'none'
        : new Set(matched.map((k) => k.look)).size === 1
          ? 'swatch-only'
          : 'other';
    if (legend === 'none' && (kind !== 'line' || !input.chartLike)) continue;
    const labelled = list.length - unlabelled.length;
    const tier: Tier =
      legend === 'swatch-only' && labelled === 0 && !input.table ? 'likely' : 'needs-review';
    const hit: ChartColorOnlyHit = {
      tier,
      kind,
      colors,
      grayscale: test,
      legend,
      keys: matched.map((k) => k.text),
      labelled,
      table: input.table,
    };
    if (
      !best ||
      (hit.tier === 'likely' && best.tier !== 'likely') ||
      (hit.tier === best.tier &&
        (hit.colors.length > best.colors.length ||
          (hit.colors.length === best.colors.length &&
            KIND_ORDER.indexOf(hit.kind) < KIND_ORDER.indexOf(best.kind))))
    )
      best = hit;
  }
  return best;
}

export interface CanvasChartInput {
  /** The colours the canvas paints most (see `dominantColors`), most common first. */
  colors: string[];
  /** The HTML legend next to the canvas, if any (a legend drawn on the canvas can't be read). */
  legend: LegendKey[];
  table: boolean;
  /** The canvas's name, class, id or caption says it is a chart. */
  chartLike: boolean;
  /**
   * The line styles the page stroked on the canvas (see `installCanvasStrokeRecorder`), when they
   * were recorded. Absent: line styles are unknown.
   */
  strokes?: CanvasStroke[];
}

export interface CanvasChartHit {
  tier: 'needs-review';
  /** The colours that look alike in grayscale. */
  colors: string[];
  grayscale: GrayscaleTest;
  legend: 'swatch-only' | 'none';
  keys: string[];
  table: boolean;
  /**
   * What the recorded strokes say about the line styles of those colours: `same` when the page
   * stroked them with the same dash pattern and width, `unknown` when it wasn't recorded or the
   * colours weren't stroked (bars, areas).
   */
  lineStyles: 'same' | 'unknown';
}

/** More colours than this on one canvas is a picture, a heat map or a gradient, not series. */
const MAX_CANVAS_COLORS = 8;

/**
 * Pure check for states/chart-color-only on a chart drawn on a `<canvas>`. Only its colours can be
 * read (see `dominantColors`): line styles, markers, patterns and labels drawn on the canvas can't.
 * So a canvas is reported, always as `needs-review`, when two or more of its 2 to 8 colours are
 * under 3:1 apart in grayscale, and:
 *
 * - an HTML legend next to it keys those colours with swatches that differ only by colour; or
 * - there is no such legend and the canvas says it is a chart (its name, class, id or caption).
 *
 * Not reported when the legend's keys for those colours differ in shape or line style: the legend
 * shows a cue besides colour, and the chart most likely draws it too. Not reported either when the
 * recorded strokes (`strokes`) show that every pair of look-alike colours was drawn with different
 * line styles (solid and dashed, or one line at least twice as wide): G111's cue besides colour,
 * drawn on the canvas itself.
 */
export function detectCanvasChartColorOnly(input: CanvasChartInput): CanvasChartHit | undefined {
  if (input.colors.length < 2 || input.colors.length > MAX_CANVAS_COLORS) return undefined;
  const test = grayscaleTest(input.colors);
  if (!test || test.survives) return undefined;
  const strokes = input.strokes ?? [];
  const pairs = test.collapsed.filter((p) => !linesTellApart(p.a, p.b, strokes, sameColor));
  if (pairs.length === 0) return undefined;
  const colors = [...new Set(pairs.flatMap((p) => [p.a, p.b]))];
  const matched = colors.flatMap((c) => {
    const key = input.legend.find((k) => sameColor(k.color, c));
    return key ? [key] : [];
  });
  if (matched.length >= 2 && new Set(matched.map((k) => k.look)).size > 1) return undefined;
  const legend = matched.length >= 2 ? 'swatch-only' : 'none';
  if (legend === 'none' && !input.chartLike) return undefined;
  return {
    tier: 'needs-review',
    colors,
    // Only the pairs no line style tells apart.
    grayscale: { ...test, collapsed: pairs },
    legend,
    keys: legend === 'swatch-only' ? matched.map((k) => k.text) : [],
    table: input.table,
    lineStyles: colors.every((c) => strokes.some((st) => st.color && sameColor(st.color, c)))
      ? 'same'
      : 'unknown',
  };
}
