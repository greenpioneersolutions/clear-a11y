import {
  detectFaintPart,
  detectGraphicContrast,
  graphicContrastRule,
  type PartMeasure,
} from '../rules/graphic-contrast.js';
import { NON_TEXT_CONTRAST_THRESHOLD } from './color.js';
import { round, type VisualRun } from './context.js';
import { viewportClip, viewportShot, withScrollRestored } from './contrast.js';
import type { Box } from './geometry.js';
import { cssHex, partGroups, rasterParts } from './graphic-parts.js';
import { type GraphicMeasure, measureGraphic } from './graphics.js';
import type { RgbaImage } from './pixels.js';
import type { GraphicCandidate } from './probe.js';
import { suggestTextColor } from './suggest-color.js';

/** Graphics measured part by part per page view, and the time a part pass needs (#562). */
const MAX_PART_GRAPHICS = 5;
const PART_PASS_MS = 1_500;
/** Parts (colours) of one SVG graphic shot one by one, and the most shapes read from it. */
const MAX_PART_GROUPS = 8;
const MAX_SHAPES = 400;

/**
 * SC 1.4.11 for informative graphics (#194 item 4): named inline SVG, small SVG icons shown with
 * `<img>`, `role="img"` elements, images and canvases named as a chart, and the icons of icon-only
 * links, measured on the real pixels against what is behind them. Each graphic is scrolled into view
 * and shot twice, shown and hidden (`visibility: hidden`); the pixels that differ are the graphic's,
 * and the hidden shot is the exact color behind each one. SVG text is hidden in both shots (it is
 * text, SC 1.4.3). A chart whose strongest part reaches 3:1 is then measured part by part (#562):
 * an SVG chart shape colour by shape colour, each hidden in turn, and a raster chart colour by
 * colour, leaving out gridlines, axes, backgrounds and other guides; its faintest part under 3:1 is
 * asked about. Whether a faint graphic or part is needed to understand the content is a human call
 * (Understanding 1.4.11), so a finding is always `needs-review`. The page's scroll positions are
 * put back afterwards.
 */
export async function checkGraphicContrast(run: VisualRun): Promise<void> {
  const max = run.config.maxNonTextCandidates;
  if (max <= 0) return;
  await withScrollRestored(run.ctx.page, async () => {
    const found: GraphicCandidate[] = await run.ctx.page.evaluate(
      (limit) => window.__ca11yVisual.graphicCandidates(limit),
      max + 1,
    );
    // More graphics than the cap: the rest are a gap, not a silent pass (ADR 0026).
    if (found.length > max) run.ctx.reportIncomplete?.('cap', { ruleId: graphicContrastRule.id });
    let partGraphics = 0;
    for (const c of found.slice(0, max)) {
      if (run.outOfTime(2_000)) break;
      const r = await captureGraphic(run, c, !!c.parts && partGraphics < MAX_PART_GRAPHICS);
      if (!r) continue;
      if (r.partsMeasured) partGraphics++;
      if (detectGraphicContrast(r.whole)) await reportGraphic(run, c, r.whole);
      else if (r.faint) await reportFaintPart(run, c, r.whole, r.faint, r.parts);
    }
  });
}

/** Pure: true when `clip` shows the whole of `box` (1px tolerance), so no part is left out. */
export function showsWhole(clip: Box, box: Box): boolean {
  const tol = 1;
  return (
    clip.x <= box.x + tol &&
    clip.y <= box.y + tol &&
    clip.x + clip.width >= box.x + box.width - tol &&
    clip.y + clip.height >= box.y + box.height - tol
  );
}

/** What the shots of one graphic measure. */
interface GraphicCapture {
  whole: GraphicMeasure;
  /** True when its parts were measured one by one (a chart whose strongest part reaches 3:1). */
  partsMeasured: boolean;
  /** Every part measured, and the faintest one under 3:1. */
  parts: PartMeasure[];
  faint?: PartMeasure;
}

/**
 * Shoots the graphic shown and hidden where people see it, and, when `withParts` and it reaches
 * 3:1 as a whole, measures its parts. A graphic that doesn't fit where it can be seen (taller than
 * the screen, cut off by a container) is skipped: the part left out may be the one with enough
 * contrast.
 */
async function captureGraphic(
  run: VisualRun,
  c: GraphicCandidate,
  withParts: boolean,
): Promise<GraphicCapture | undefined> {
  const { page } = run.ctx;
  const view = await page.evaluate((id) => window.__ca11yVisual.controlView(id), c.id);
  if (!view) return undefined;
  const clip = viewportClip(view.box, 0, view.bounds);
  if (!clip || !showsWhole(clip, view.box)) return undefined;
  const all = [c.id, ...c.textIds];
  try {
    if (c.textIds.length)
      await page.evaluate((ids) => window.__ca11yVisual.setLifted(ids, true), c.textIds);
    const shown = await viewportShot(page, clip);
    await page.evaluate((id) => window.__ca11yVisual.setLifted([id], true), c.id);
    const hidden = await viewportShot(page, clip);
    if (Math.abs(shown.width / clip.width - 1) > 0.01) return undefined; // Pixel math assumes DPR 1.
    const whole = measureGraphic(shown, hidden);
    if (!whole) return undefined;
    if (!withParts || detectGraphicContrast(whole) || run.outOfTime(PART_PASS_MS))
      return { whole, partsMeasured: false, parts: [] };
    // The graphic back on screen, its text still hidden, as in the shown shot.
    await page.evaluate((id) => window.__ca11yVisual.setLifted([id], false), c.id);
    const parts =
      c.parts === 'svg' ? await svgParts(run, c, clip, shown) : rasterPartMeasures(shown);
    const faint = detectFaintPart(parts);
    return { whole, partsMeasured: true, parts, ...(faint ? { faint } : {}) };
  } finally {
    await page
      .evaluate((ids) => window.__ca11yVisual.setLifted(ids, false), all)
      .catch(() => undefined);
  }
}

/**
 * The parts of an inline SVG chart (#562): shapes drawn in the same colours, without gridlines,
 * axes, backgrounds and other guides (`partGroups`). Each part is hidden in turn and shot again;
 * the pixels that differ from `shown` are the part's, and the new shot is what is behind each one
 * (the plot area, a gridline, the page), so each part is rated against its own adjacent colours.
 */
async function svgParts(
  run: VisualRun,
  c: GraphicCandidate,
  clip: Box,
  shown: RgbaImage,
): Promise<PartMeasure[]> {
  const { page } = run.ctx;
  const shapes = await page.evaluate(([id, max]) => window.__ca11yVisual.graphicParts(id, max), [
    c.id,
    MAX_SHAPES,
  ] as const);
  if (!shapes) return [];
  const out: PartMeasure[] = [];
  for (const g of partGroups(shapes).slice(0, MAX_PART_GROUPS)) {
    let hidden: RgbaImage;
    try {
      await page.evaluate((ids) => window.__ca11yVisual.setLifted(ids, true), g.ids);
      hidden = await viewportShot(page, clip);
    } finally {
      await page.evaluate((ids) => window.__ca11yVisual.setLifted(ids, false), g.ids);
    }
    const m = measureGraphic(shown, hidden);
    if (!m) continue;
    out.push({
      color: cssHex(g.color) ?? m.colors[0]?.hex ?? g.color,
      kind: g.kind,
      shapes: g.ids.length,
      ratio: m.partRatio,
      pixels: m.samples,
      ...(m.main ? { main: m.main } : {}),
      behind: m.behind,
    });
  }
  return out;
}

/** The parts of a raster chart (#562), read from the colours of its pixels (`rasterParts`). */
function rasterPartMeasures(shown: RgbaImage): PartMeasure[] {
  const reading = rasterParts(shown);
  if (!reading) return [];
  return reading.parts.map((p) => ({
    color: p.hex,
    kind: 'color' as const,
    shapes: 0,
    ratio: p.ratio,
    pixels: p.pixels,
    main: p.color,
    behind: [reading.background],
  }));
}

const GRAPHIC_WORD: Record<GraphicCandidate['kind'], string> = {
  svg: 'graphic',
  img: 'icon',
  'role-img': 'graphic',
  canvas: 'graphic',
  'link-icon': 'link icon',
};

async function reportGraphic(
  run: VisualRun,
  c: GraphicCandidate,
  m: GraphicMeasure,
): Promise<void> {
  const what = GRAPHIC_WORD[c.kind];
  const best = round(m.strongest);
  const suggestion = m.main
    ? suggestTextColor({
        color: m.main,
        opacity: 1,
        backgrounds: m.behind,
        threshold: NON_TEXT_CONTRAST_THRESHOLD,
      })
    : undefined;
  const main = m.colors[0];
  const fix = [
    graphicContrastRule.fix,
    ...(suggestion && main && suggestion.direction !== 'same'
      ? [
          `For its main color (about ${main.hex}), the nearest color with the same hue and a contrast ratio of at least ${NON_TEXT_CONTRAST_THRESHOLD}:1 against what is behind it is ${suggestion.hex}, ${suggestion.direction} than now (${suggestion.ratio}:1 behind 90% of the measured pixels).`,
        ]
      : []),
  ].join(' ');
  await run.emit(graphicContrastRule, {
    selector: c.selector,
    message: `The ${what} "${c.name}" has no part with 3:1 contrast: even its strongest part reaches only ${best}:1 against the colors next to it (measured on ${m.samples} pixels). People with low vision may not see it.`,
    question: `The ${what} "${c.name}" reaches at most ${best}:1 against the colors next to it, under the 3:1 that SC 1.4.11 asks of graphics people need to understand the content. Is this ${what} needed to understand the content (not decoration, a logo or a photo)?`,
    evidence: {
      data: {
        method: 'real-pixel',
        threshold: NON_TEXT_CONTRAST_THRESHOLD,
        graphic: c.kind,
        name: c.name,
        strongestRatio: best,
        strongPixels: m.strongPixels,
        medianRatio: round(m.median),
        graphicPixels: m.samples,
        colors: m.colors,
        ...(suggestion && suggestion.direction !== 'same'
          ? { suggestedColor: suggestion.hex }
          : {}),
      },
    },
    fix,
    screenshot: true,
  });
}

/** How a faint part is named in a sentence, and whether it takes a plural verb. */
function partLabel(p: PartMeasure): { noun: string; plural: boolean } {
  switch (p.kind) {
    case 'line':
      return p.shapes > 1 ? { noun: 'lines', plural: true } : { noun: 'line', plural: false };
    case 'points':
      return { noun: 'points', plural: true };
    case 'bars':
      return p.shapes > 1 ? { noun: 'bars', plural: true } : { noun: 'bar', plural: false };
    case 'shapes':
      return p.shapes > 1 ? { noun: 'shapes', plural: true } : { noun: 'shape', plural: false };
    default:
      return { noun: 'part', plural: false };
  }
}

/** A part as listed in the evidence, without the pixel samples. */
const listed = (p: PartMeasure) => ({
  color: p.color,
  kind: p.kind,
  ...(p.shapes ? { shapes: p.shapes } : {}),
  ratio: round(p.ratio),
  pixels: p.pixels,
});

/**
 * Reports the faintest part of a chart that reaches 3:1 as a whole (#562): it names the part, its
 * colour and its ratio, and asks whether it is needed. Never `violation`.
 */
async function reportFaintPart(
  run: VisualRun,
  c: GraphicCandidate,
  whole: GraphicMeasure,
  faint: PartMeasure,
  parts: readonly PartMeasure[],
): Promise<void> {
  const what = GRAPHIC_WORD[c.kind];
  const ratio = round(faint.ratio);
  const best = round(whole.strongest);
  const { noun, plural } = partLabel(faint);
  const reach = plural ? 'reach' : 'reaches';
  const suggestion = faint.main
    ? suggestTextColor({
        color: faint.main,
        opacity: 1,
        backgrounds: faint.behind,
        threshold: NON_TEXT_CONTRAST_THRESHOLD,
      })
    : undefined;
  const changed = suggestion && suggestion.direction !== 'same' ? suggestion : undefined;
  const fix = [
    graphicContrastRule.fix,
    ...(changed
      ? [
          `For the ${noun} drawn in ${faint.color}, the nearest color with the same hue and a contrast ratio of at least ${NON_TEXT_CONTRAST_THRESHOLD}:1 against what is next to ${plural ? 'them' : 'it'} is ${changed.hex}, ${changed.direction} than now.`,
        ]
      : []),
  ].join(' ');
  await run.emit(graphicContrastRule, {
    selector: c.selector,
    message: `Part of the ${what} "${c.name}" is faint: the ${noun} drawn in ${faint.color} ${reach} only ${ratio}:1 against the colors next to ${plural ? 'them' : 'it'} (measured on ${faint.pixels} pixels), while its strongest part reaches ${best}:1. People with low vision may not see that part.`,
    question: `In the ${what} "${c.name}", the ${noun} drawn in ${faint.color} ${reach} only ${ratio}:1 against the colors next to ${plural ? 'them' : 'it'}, under the 3:1 that SC 1.4.11 asks of the parts of a graphic people need to understand the content. Gridlines, axes and backgrounds were left out. Is this part needed to understand the content (data, not a guide or decoration)?`,
    evidence: {
      data: {
        method: c.parts === 'raster' ? 'real-pixel-colors' : 'real-pixel-parts',
        threshold: NON_TEXT_CONTRAST_THRESHOLD,
        graphic: c.kind,
        name: c.name,
        strongestRatio: best,
        faintPart: listed(faint),
        parts: parts.map(listed),
        ...(changed ? { suggestedColor: changed.hex } : {}),
      },
    },
    fix,
    screenshot: true,
  });
}
