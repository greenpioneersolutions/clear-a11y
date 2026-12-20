import type { Page } from '@clear-a11y/browser';
import {
  contrastOverBackgroundRule,
  detectContrastOverBackground,
} from '../rules/contrast-over-background.js';
import { detectNonTextContrast, nonTextContrastRule } from '../rules/non-text-contrast.js';
import {
  detectSymbolContrast,
  SYMBOL_THRESHOLD,
  symbolContrastRule,
  symbolMeetsContrast,
} from '../rules/symbol-contrast.js';
import { contrastRatio, parseCssColor, type Rgba, textContrastThreshold } from './color.js';
import { round, type VisualRun } from './context.js';
import type { Box } from './geometry.js';
import {
  diffMask,
  glyphContrast,
  lineSamples,
  type GlyphContrast,
  medianColor,
  percentile,
  pixelAt,
  type RgbaImage,
} from './pixels.js';
import { decodePng } from './png.js';
import type { ContrastCandidate, ContrastCandidates, NonTextCandidate } from './probe.js';

/** Largest region screenshotted per text element (long paragraphs are sampled from the top). */
const MAX_CLIP = { width: 1200, height: 300 };

/**
 * Pure: the box padded by `pad`, cut to `bounds` (the viewport), to `within` when given (the part
 * of the viewport a frame shows, for text in a frame) and to at most `max`, in the box's
 * coordinates. Undefined when less than 2x2 pixels are left.
 */
export function clampClip(
  b: Box,
  pad: number,
  bounds: { width: number; height: number },
  max: { width: number; height: number } = MAX_CLIP,
  within?: Box,
): Box | undefined {
  const x = Math.max(0, Math.floor(b.x - pad), within ? Math.ceil(within.x) : 0);
  const y = Math.max(0, Math.floor(b.y - pad), within ? Math.ceil(within.y) : 0);
  const r = Math.min(
    bounds.width,
    Math.ceil(b.x + b.width + pad),
    x + max.width,
    within ? Math.floor(within.x + within.width) : Infinity,
  );
  const btm = Math.min(
    bounds.height,
    Math.ceil(b.y + b.height + pad),
    y + max.height,
    within ? Math.floor(within.y + within.height) : Infinity,
  );
  return r - x >= 2 && btm - y >= 2 ? { x, y, width: r - x, height: btm - y } : undefined;
}

/** Glyph pixels needed before a measurement counts as a verified pass. */
const MIN_PASS_SAMPLES = 20;

/**
 * Pure: true when a real-pixel measurement is complete enough to record as a pass (ADR 0003).
 * Every glyph pixel at or above the threshold is not enough on its own: the screenshot must
 * cover the element's whole text (long text is only sampled from the top, and text larger than
 * the screen is only partly on it) and enough glyph pixels must have been measured.
 */
export function isVerifiedPass(
  measured: GlyphContrast | undefined,
  clip: Box,
  text: Box,
): measured is GlyphContrast {
  if (!measured || measured.samples < MIN_PASS_SAMPLES) return false;
  const tol = 1;
  return (
    clip.x <= text.x + tol &&
    clip.y <= text.y + tol &&
    clip.x + clip.width >= text.x + text.width - tol &&
    clip.y + clip.height >= text.y + text.height - tol
  );
}

/**
 * Pure: the box padded by `pad`, cut to `bounds` (where the control and its surroundings can be
 * seen), in viewport coordinates. Undefined when less than 2x2 pixels are left. Unlike text, a
 * control is captured whole when it fits, so every side that can be seen is measured.
 */
export function viewportClip(box: Box, pad: number, bounds: Box): Box | undefined {
  const x = Math.max(Math.ceil(bounds.x), Math.floor(box.x - pad));
  const y = Math.max(Math.ceil(bounds.y), Math.floor(box.y - pad));
  const r = Math.min(Math.floor(bounds.x + bounds.width), Math.ceil(box.x + box.width + pad));
  const btm = Math.min(Math.floor(bounds.y + bounds.height), Math.ceil(box.y + box.height + pad));
  return r - x >= 2 && btm - y >= 2 ? { x, y, width: r - x, height: btm - y } : undefined;
}

/** A region of the viewport as it is on screen, in viewport coordinates. */
async function viewportShot(page: Page, clip: Box): Promise<RgbaImage> {
  return decodePng(await page.screenshot({ clip, animations: 'disabled', caret: 'hide' }));
}

/**
 * Runs `measure` with the page's scroll positions saved, and puts them back afterwards: the window
 * and every element that scrolls inside itself (a dialog, a list), because each text element or
 * control is scrolled into view to be captured where people see it. Later checks then start
 * from the page as it was.
 */
async function withScrollRestored(page: Page, measure: () => Promise<void>): Promise<void> {
  await page.evaluate(() => window.__ca11yVisual.saveScroll());
  try {
    await measure();
  } finally {
    // A failed restore (the page went away) must not hide the measurement's own error.
    await page.evaluate(() => window.__ca11yVisual.restoreScroll()).catch(() => undefined);
  }
}

/**
 * SC 1.4.3 for text on non-solid backgrounds (images, gradients, overlapping layers): screenshot
 * the text twice, shown and with `color: transparent`. The difference is the glyph mask; the
 * second shot is the exact background under every glyph pixel. Each element is scrolled into view
 * and captured from the screen, so text in a modal dialog or other fixed content is where its
 * pixels are; the page's scroll positions are put back afterwards.
 */
export async function checkTextContrast(run: VisualRun): Promise<void> {
  await withScrollRestored(run.ctx.page, () => measureTextContrast(run));
}

/**
 * Pure: the ADR 0026 gaps of one text-contrast pass, by rule. `cap`: candidates were left over
 * after `visual.maxContrastCandidates`. `incomplete`: visible text the measurement can't handle
 * (gradient text, a transparent fill, a color it can't read). Each is reported for both text
 * rules, because a skipped element may be text or a symbol.
 */
export function contrastGaps(
  found: Pick<ContrastCandidates, 'truncated' | 'unmeasured'>,
  unreadableColors: number,
): { reason: 'cap' | 'incomplete'; ruleId: string }[] {
  const ruleIds = [contrastOverBackgroundRule.id, symbolContrastRule.id];
  const reasons: ('cap' | 'incomplete')[] = [];
  if (found.unmeasured > 0 || unreadableColors > 0) reasons.push('incomplete');
  if (found.truncated) reasons.push('cap');
  return reasons.flatMap((reason) => ruleIds.map((ruleId) => ({ reason, ruleId })));
}

async function measureTextContrast(run: VisualRun): Promise<void> {
  const { page } = run.ctx;
  const found: ContrastCandidates = await page.evaluate(
    (max) => window.__ca11yVisual.contrastCandidates(max),
    run.config.maxContrastCandidates,
  );
  let unreadableColors = 0;
  try {
    for (const c of found.candidates) {
      const fg = parseCssColor(c.color);
      if (!fg) unreadableColors++;
      // A candidate skipped anyway is not work the budget cut, so check that first.
      if (!fg || fg.a === 0) continue;
      if (run.outOfTime(2_000)) {
        run.ctx.log.debug('engine-visual: contrast budget exhausted', {
          remaining: found.candidates.length,
        });
        break;
      }
      await measureCandidate(run, c, fg);
    }
  } finally {
    // Text left unmeasured is a gap, not a silent pass (ADR 0026, #188).
    for (const gap of contrastGaps(found, unreadableColors))
      run.ctx.reportIncomplete?.(gap.reason, { ruleId: gap.ruleId });
  }
}

/** Screenshots one candidate shown and hidden, and reports or records what the pixels say. */
async function measureCandidate(run: VisualRun, c: ContrastCandidate, fg: Rgba): Promise<void> {
  const { page } = run.ctx;
  const at = await page.evaluate(
    (id) => ({
      text: window.__ca11yVisual.textViewportBox(id),
      viewport: window.__ca11yVisual.viewportSize(),
      // Text in a frame is only seen through the frame: capture no more than that.
      frame: window.__ca11yVisual.frameBounds(id),
    }),
    c.id,
  );
  const clip = at.text && clampClip(at.text, 2, at.viewport, MAX_CLIP, at.frame);
  if (!at.text || !clip) return;
  const shown = await viewportShot(page, clip);
  await page.evaluate((id) => window.__ca11yVisual.setHidden(id, true), c.id);
  let hidden: RgbaImage;
  try {
    hidden = await viewportShot(page, clip);
  } finally {
    await page.evaluate((id) => window.__ca11yVisual.setHidden(id, false), c.id);
  }
  if (shown.width !== hidden.width || shown.height !== hidden.height) return;
  const measured = glyphContrast(diffMask(shown, hidden), hidden, fg, c.opacity);
  const complete = isVerifiedPass(measured, clip, at.text);
  if (c.symbols) await settleSymbol(run, c, c.symbols.alone, measured, complete);
  else await settleText(run, c, measured, complete);
}

const measurement = (m: GlyphContrast) => ({
  method: 'real-pixel',
  median: round(m.median),
  p10: round(m.p10),
  worst: round(m.worst),
  glyphPixels: m.samples,
});

/** SC 1.4.3 for text on a background that is not one solid color. */
async function settleText(
  run: VisualRun,
  c: ContrastCandidate,
  measured: GlyphContrast | undefined,
  complete: boolean,
): Promise<void> {
  const threshold = textContrastThreshold(c.fontSize, c.fontWeight);
  const tier = detectContrastOverBackground(measured, threshold);
  if (!measured) return;
  if (!tier) {
    // ADR 0003: a complete real-pixel pass settles axe's "background could not be determined".
    if (complete) {
      run.ctx.recordPass?.({
        ruleId: contrastOverBackgroundRule.id,
        wcag: contrastOverBackgroundRule.wcag,
        selector: c.selector,
        evidence: {
          data: { ...measurement(measured), threshold, color: c.color, background: c.reason },
        },
      });
    }
    return;
  }
  const where =
    c.reason === 'background-image'
      ? 'a background image or gradient'
      : c.reason === 'obscured'
        ? 'a background partly covered by another element'
        : 'an overlapping element';
  await run.emit(contrastOverBackgroundRule, {
    selector: c.selector,
    tier,
    message:
      tier === 'violation'
        ? `Text "${c.text}" over ${where} has a median contrast of ${round(measured.median)}:1 against the real pixels behind it (needs ${threshold}:1). Most of it is hard to read for people with low vision.`
        : `Part of the text "${c.text}" over ${where} drops to ${round(measured.p10)}:1 against the pixels behind it (needs ${threshold}:1), although the median is ${round(measured.median)}:1.`,
    evidence: {
      data: {
        ...measurement(measured),
        threshold,
        color: c.color,
        fontSize: c.fontSize,
        fontWeight: c.fontWeight,
        background: c.reason,
      },
    },
    screenshot: true,
  });
}

/**
 * Content that is only symbols (an arrow link, a check mark) on any background. WCAG counts
 * characters used as symbols as non-text content (Understanding 1.4.3 and 1.4.11, "symbolic or
 * graphical text characters"), so the bar is 1.4.11's 3:1. A complete measurement at 3:1 or more
 * is recorded as a pass for 1.4.3 and 1.4.11 (ADR 0003), which settles axe's open "only non-text
 * characters" question for the element; under 3:1 it is reported as visual/symbol-contrast.
 */
async function settleSymbol(
  run: VisualRun,
  c: ContrastCandidate,
  alone: boolean,
  measured: GlyphContrast | undefined,
  complete: boolean,
): Promise<void> {
  if (!measured) return;
  const data = {
    ...measurement(measured),
    threshold: SYMBOL_THRESHOLD,
    content: 'symbols',
    color: c.color,
    background: c.reason,
  };
  if (symbolMeetsContrast(measured)) {
    if (complete) {
      run.ctx.recordPass?.({
        ruleId: symbolContrastRule.id,
        wcag: ['1.4.3', ...symbolContrastRule.wcag],
        selector: c.selector,
        evidence: { data },
      });
    }
    return;
  }
  const tier = detectSymbolContrast(measured, { text: c.text, alone });
  if (!tier) return;
  await run.emit(symbolContrastRule, {
    selector: c.selector,
    tier,
    message:
      tier === 'likely'
        ? `The symbol "${c.text}" is all this element shows, and it reaches only ${round(measured.median)}:1 against the pixels behind it (needs ${SYMBOL_THRESHOLD}:1). People with low vision may not see it or what it means.`
        : `The symbol "${c.text}" ${measured.median < SYMBOL_THRESHOLD ? `reaches only ${round(measured.median)}:1` : `drops to ${round(measured.p10)}:1 over part of its background`} against the pixels behind it (needs ${SYMBOL_THRESHOLD}:1 when it is needed to understand the content or use the control).`,
    ...(tier === 'needs-review'
      ? {
          question: `Is the symbol "${c.text}" needed to understand the content or use the control (not only decoration)? If yes, it needs 3:1 contrast against its background.`,
        }
      : {}),
    evidence: { data: { ...data, fontSize: c.fontSize, alone } },
    screenshot: true,
  });
}

type Side = 'top' | 'right' | 'bottom' | 'left';
const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

interface NonTextMeasure {
  sideRatios: number[];
  fillRatio: number;
  iconRatio?: number;
  /** The sides that could be measured: the others were off screen or cut off by a container. */
  measured: Side[];
}

/**
 * Samples just outside, on, and just inside each side of the control's border box. A side whose
 * samples fall outside the image (off screen, or cut off by a dialog that scrolls) is skipped.
 */
export function measureBoundary(
  img: RgbaImage,
  box: Box,
  c: NonTextCandidate,
): NonTextMeasure | undefined {
  const x0 = box.x;
  const y0 = box.y;
  const x1 = box.x + box.width - 1;
  const y1 = box.y + box.height - 1;
  const { top, right, bottom, left } = c.borders;
  const span = (a: number, b: number): [number, number] => [
    Math.round(a + (b - a) * 0.2),
    Math.round(a + (b - a) * 0.8),
  ];
  const [hx0, hx1] = span(x0, x1);
  const [vy0, vy1] = span(y0, y1);
  const h = (y: number) => lineSamples(img, { x: hx0, y }, { x: hx1, y });
  const v = (x: number) => lineSamples(img, { x, y: vy0 }, { x, y: vy1 });
  /** Every pixel row/column inside the border (inset, outset and native painting differ). */
  const within = (bw: number, line: (i: number) => ReturnType<typeof h>) =>
    Array.from({ length: Math.max(1, Math.ceil(bw)) }, (_, i) => line(i));
  const sides = [
    { out: h(y0 - 2), on: within(top, (i) => h(y0 + i)), fill: h(y0 + Math.ceil(top) + 2) },
    { out: v(x1 + 2), on: within(right, (i) => v(x1 - i)), fill: v(x1 - Math.ceil(right) - 2) },
    { out: h(y1 + 2), on: within(bottom, (i) => h(y1 - i)), fill: h(y1 - Math.ceil(bottom) - 2) },
    { out: v(x0 - 2), on: within(left, (i) => v(x0 + i)), fill: v(x0 + Math.ceil(left) + 2) },
  ];
  const outside = medianColor(sides.flatMap((s) => s.out));
  const fill = medianColor(sides.flatMap((s) => s.fill));
  if (!outside || !fill) return undefined;
  const sideRatios: number[] = [];
  const measured: Side[] = [];
  sides.forEach((s, i) => {
    const out = medianColor(s.out);
    if (!out) return;
    const ratios = s.on.flatMap((line) => {
      const on = medianColor(line);
      return on ? [contrastRatio(on, out)] : [];
    });
    if (!ratios.length) return;
    sideRatios.push(Math.max(...ratios));
    measured.push(SIDES[i] as Side);
  });
  const result: NonTextMeasure = { sideRatios, fillRatio: contrastRatio(fill, outside), measured };
  if (c.kind === 'icon-button') {
    const inset = Math.ceil(Math.max(top, right, bottom, left)) + 1;
    const ratios: number[] = [];
    // Only the part of the button inside the image.
    for (let y = Math.max(0, y0 + inset); y <= Math.min(img.height - 1, y1 - inset); y++)
      for (let x = Math.max(0, x0 + inset); x <= Math.min(img.width - 1, x1 - inset); x++)
        ratios.push(contrastRatio(pixelAt(img, x, y), fill));
    result.iconRatio = ratios.length ? percentile(ratios, 99) : 0;
  }
  return result;
}

/**
 * Pure: true when the sides that couldn't be measured can be judged by the ones that were: each
 * has the same border width and color as a measured side, and no box shadow can draw a cue on one
 * side only. A tall text area shows only its left and right sides at once; a field with a strong
 * underline that is off screen must not be reported from its faint visible sides.
 */
export function unmeasuredSidesMatch(c: NonTextCandidate, measured: readonly Side[]): boolean {
  const missing = SIDES.filter((s) => !measured.includes(s));
  if (!missing.length) return true;
  if (!measured.length || c.shadow) return false;
  return missing.every((m) =>
    measured.some((s) => c.borders[s] === c.borders[m] && c.borderColors[s] === c.borderColors[m]),
  );
}

/**
 * SC 1.4.11: boundaries of form fields and icon-only buttons against the page behind them. Each
 * control is scrolled into view and captured from the screen, so a modal dialog or other fixed
 * content is where its pixels are; the page's scroll positions are put back afterwards.
 */
export async function checkNonTextContrast(run: VisualRun): Promise<void> {
  await withScrollRestored(run.ctx.page, async () => {
    const candidates: NonTextCandidate[] = await run.ctx.page.evaluate(
      (max) => window.__ca11yVisual.nonTextCandidates(max),
      run.config.maxNonTextCandidates,
    );
    for (const c of candidates) {
      if (run.outOfTime(2_000)) break;
      await measureNonText(run, c);
    }
  });
}

/** Padding around a control's border box: room for the samples just outside it. */
const NON_TEXT_PAD = 4;

/**
 * Measures one control where people see it, without a focus ring: a focused control is blurred
 * first (its ring can reach 3:1 and hide a faint resting border) and focused again afterwards. It
 * is scrolled into view and captured from the screen. Only the part that can be seen is captured,
 * so a control taller than the screen, or cut off by a dialog that scrolls, is judged by its
 * visible sides.
 */
async function measureNonText(run: VisualRun, c: NonTextCandidate): Promise<void> {
  const { page } = run.ctx;
  const blurred = await page.evaluate((id) => window.__ca11yVisual.blurIfFocused(id), c.id);
  let m: NonTextMeasure | undefined;
  try {
    m = await measureControl(page, c);
  } finally {
    if (blurred) await page.evaluate((id) => window.__ca11yVisual.focus(id), c.id);
  }
  if (!m || !detectNonTextContrast(m) || !unmeasuredSidesMatch(c, m.measured)) return;
  const what = c.kind === 'input' ? 'form field' : 'icon-only button';
  await run.emit(nonTextContrastRule, {
    selector: c.selector,
    message: `This ${what} has no visual cue with 3:1 contrast: its border reaches ${round(Math.max(...m.sideRatios))}:1 and its fill ${round(m.fillRatio)}:1 against the page${m.iconRatio !== undefined ? `, its icon ${round(m.iconRatio)}:1` : ''}. People with low vision may not see the control.`,
    evidence: {
      data: {
        method: 'real-pixel',
        threshold: 3,
        borderRatios: m.sideRatios.map((r) => round(r)),
        fillRatio: round(m.fillRatio),
        ...(m.iconRatio !== undefined ? { iconRatio: round(m.iconRatio) } : {}),
      },
    },
    screenshot: true,
  });
}

async function measureControl(
  page: Page,
  c: NonTextCandidate,
): Promise<NonTextMeasure | undefined> {
  const view = await page.evaluate((id) => window.__ca11yVisual.controlView(id), c.id);
  if (!view) return undefined;
  const clip = viewportClip(view.box, NON_TEXT_PAD, view.bounds);
  if (!clip) return undefined;
  const img = await viewportShot(page, clip);
  const scale = img.width / clip.width;
  if (Math.abs(scale - 1) > 0.01) return undefined; // Pixel math assumes deviceScaleFactor 1.
  const local: Box = {
    x: Math.round(view.box.x - clip.x),
    y: Math.round(view.box.y - clip.y),
    width: Math.round(view.box.width),
    height: Math.round(view.box.height),
  };
  return measureBoundary(img, local, c);
}
