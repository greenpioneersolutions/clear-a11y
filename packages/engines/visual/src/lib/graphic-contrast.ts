import { detectGraphicContrast, graphicContrastRule } from '../rules/graphic-contrast.js';
import { NON_TEXT_CONTRAST_THRESHOLD } from './color.js';
import { round, type VisualRun } from './context.js';
import { viewportClip, viewportShot, withScrollRestored } from './contrast.js';
import type { Box } from './geometry.js';
import { type GraphicMeasure, measureGraphic } from './graphics.js';
import type { GraphicCandidate } from './probe.js';
import { suggestTextColor } from './suggest-color.js';

/**
 * SC 1.4.11 for informative graphics (#194 item 4): named inline SVG, small SVG icons shown with
 * `<img>` and `role="img"` elements, measured on the real pixels against what is behind them. Each
 * graphic is scrolled into view and shot twice, shown and hidden (`visibility: hidden`); the pixels
 * that differ are the graphic's, and the hidden shot is the exact color behind each one. SVG text is
 * hidden in both shots (it is text, SC 1.4.3). Whether a faint graphic is needed to understand the
 * content is a human call (Understanding 1.4.11), so a finding is always `needs-review`. The page's
 * scroll positions are put back afterwards.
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
    for (const c of found.slice(0, max)) {
      if (run.outOfTime(2_000)) break;
      const m = await captureGraphic(run, c);
      if (m && detectGraphicContrast(m)) await reportGraphic(run, c, m);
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

/**
 * Shoots the graphic shown and hidden where people see it. A graphic that doesn't fit where it can
 * be seen (taller than the screen, cut off by a container) is skipped: the part left out may be
 * the one with enough contrast.
 */
async function captureGraphic(
  run: VisualRun,
  c: GraphicCandidate,
): Promise<GraphicMeasure | undefined> {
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
    return measureGraphic(shown, hidden);
  } finally {
    await page
      .evaluate((ids) => window.__ca11yVisual.setLifted(ids, false), all)
      .catch(() => undefined);
  }
}

const GRAPHIC_WORD: Record<GraphicCandidate['kind'], string> = {
  svg: 'graphic',
  img: 'icon',
  'role-img': 'graphic',
  canvas: 'graphic',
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
