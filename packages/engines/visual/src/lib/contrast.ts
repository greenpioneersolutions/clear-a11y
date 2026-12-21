import type { Page } from '@clear-a11y/browser';
import {
  contrastOverBackgroundRule,
  detectContrastOverBackground,
} from '../rules/contrast-over-background.js';
import { detectNonTextContrast, nonTextContrastRule } from '../rules/non-text-contrast.js';
import {
  detectStateChangeContrast,
  stateChangeContrastRule,
} from '../rules/state-change-contrast.js';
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
  sampleEvenly,
} from './pixels.js';
import {
  controlName,
  drawnBoxConfirmed,
  labelAreaPass,
  sideSpan,
  stateChange,
} from './non-text.js';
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
  /**
   * Icon-only buttons and custom toggles: the 99th-percentile contrast of what is drawn inside
   * the border against the fill. Sliders: of every pixel of the slider against the page.
   */
  iconRatio?: number;
  /** The sides that could be measured: the others were off screen or cut off by a container. */
  measured: Side[];
  /** The border color seen on each measured side, in the order of `measured`. */
  borderSeen: Rgba[];
  /** The control's fill, just inside the border. */
  fill: Rgba;
  /** The page just outside the control. */
  outside: Rgba;
}

/**
 * Samples just outside, on, and just inside each side of the control's border box. A side whose
 * samples fall outside the image (off screen, or cut off by a dialog that scrolls) is skipped.
 * Each side is sampled where its edge is straight (`sideSpan`), so a round radio button is
 * sampled at the middle of each side, where its circle touches the box.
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
  const [hx0, hx1] = sideSpan(x0, x1, c.radius?.x);
  const [vy0, vy1] = sideSpan(y0, y1, c.radius?.y);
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
  const borderSeen: Rgba[] = [];
  sides.forEach((s, i) => {
    const out = medianColor(s.out);
    if (!out) return;
    let best: { ratio: number; color: Rgba } | undefined;
    for (const line of s.on) {
      const on = medianColor(line);
      if (!on) continue;
      const ratio = contrastRatio(on, out);
      if (!best || ratio > best.ratio) best = { ratio, color: on };
    }
    if (!best) return;
    sideRatios.push(best.ratio);
    borderSeen.push(best.color);
    measured.push(SIDES[i] as Side);
  });
  const result: NonTextMeasure = {
    sideRatios,
    fillRatio: contrastRatio(fill, outside),
    measured,
    borderSeen,
    fill,
    outside,
  };
  if (c.kind === 'icon-button' || c.kind === 'toggle' || c.kind === 'slider') {
    // A slider is its track and thumb, wherever they are in its box: every pixel against the page.
    const slider = c.kind === 'slider';
    const inset = slider ? 0 : Math.ceil(Math.max(top, right, bottom, left)) + 1;
    const against = slider ? outside : fill;
    const ratios: number[] = [];
    // Only the part of the control inside the image.
    for (let y = Math.max(0, y0 + inset); y <= Math.min(img.height - 1, y1 - inset); y++)
      for (let x = Math.max(0, x0 + inset); x <= Math.min(img.width - 1, x1 - inset); x++)
        ratios.push(contrastRatio(pixelAt(img, x, y), against));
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
 * SC 1.4.11: boundaries of form fields, icon-only buttons and the checkboxes, radio buttons,
 * switches and sliders authors draw themselves (#194), against the page behind them, and the
 * checked state (or value) of native ones. Each control is scrolled into view and captured from
 * the screen, so a modal dialog or other fixed content is where its pixels are; the page's
 * scroll positions are put back afterwards.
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

/** A control captured from the screen. */
interface ControlShot {
  img: RgbaImage;
  /** The captured area, in viewport coordinates. */
  clip: Box;
  /** The control's border box in the image. */
  local: Box;
  view: { box: Box; bounds: Box };
}

/**
 * Measures one control where people see it, without a focus ring: a focused control is blurred
 * first (its ring can reach 3:1 and hide a faint resting border) and focused again afterwards. It
 * is scrolled into view and captured from the screen. Only the part that can be seen is captured,
 * so a control taller than the screen, or cut off by a dialog that scrolls, is judged by its
 * visible sides. A native checkbox, radio button or range input is captured a second time in its
 * other state (checked or not, or the slider's other end), set without events and put back.
 */
async function measureNonText(run: VisualRun, c: NonTextCandidate): Promise<void> {
  const { page } = run.ctx;
  // A hidden input's box takes its focus ring from the input: blur and refocus the input.
  const focusId = c.controlId ?? c.id;
  const blurred = await page.evaluate((id) => window.__ca11yVisual.blurIfFocused(id), focusId);
  let shot: ControlShot | undefined;
  let other: RgbaImage | undefined;
  try {
    shot = await captureControl(page, c);
    if (shot && c.native) other = await captureOtherState(page, focusId, shot.clip);
  } finally {
    if (blurred) await page.evaluate((id) => window.__ca11yVisual.focus(id), focusId);
  }
  if (!shot) return;
  // A box is identified by its unchecked look: a checked box's mark shows its state.
  const resting = other && c.checked && c.kind === 'toggle' ? other : shot.img;
  const m = measureBoundary(resting, shot.local, c);
  if (m) await reportBoundary(run, c, m, shot);
  if (other) await reportStateChange(run, c, shot, other);
}

async function reportBoundary(
  run: VisualRun,
  c: NonTextCandidate,
  m: NonTextMeasure,
  shot: ControlShot,
): Promise<void> {
  // A custom box found from computed styles must show its own colors where it was sampled, and
  // a ring drawn outside it (an outer shadow or outline) is not where the samples look.
  if (c.kind === 'toggle' && (c.outside || !drawnBoxConfirmed(c, m))) return;
  if (!detectNonTextContrast(m) || !unmeasuredSidesMatch(c, m.measured)) return;
  if (c.label) {
    const area = await labelAreaColor(run.ctx.page, c.label, shot);
    if (area && labelAreaPass(m.fill, area)) {
      run.ctx.recordPass?.({
        ruleId: nonTextContrastRule.id,
        wcag: nonTextContrastRule.wcag,
        selector: c.selector,
        evidence: {
          data: {
            method: 'real-pixel',
            threshold: 3,
            cue: 'fill-against-label-area',
            fillRatio: round(m.fillRatio),
            labelAreaRatio: round(contrastRatio(m.fill, area)),
          },
        },
      });
      return;
    }
  }
  const what = controlName(c);
  const message =
    c.kind === 'slider'
      ? `This slider has no part with 3:1 contrast: its track and thumb reach at most ${round(m.iconRatio ?? 1)}:1 against the page. People with low vision may not see the slider or where it is set.`
      : `This ${what} has no visual cue with 3:1 contrast: its border reaches ${round(Math.max(1, ...m.sideRatios))}:1 and its fill ${round(m.fillRatio)}:1 against the page${m.iconRatio !== undefined ? `, ${c.kind === 'toggle' ? 'what is drawn inside it' : 'its icon'} ${round(m.iconRatio)}:1` : ''}. People with low vision may not see the control.`;
  await run.emit(nonTextContrastRule, {
    selector: c.selector,
    message,
    evidence: {
      data: {
        method: 'real-pixel',
        threshold: 3,
        borderRatios: m.sideRatios.map((r) => round(r)),
        fillRatio: round(m.fillRatio),
        ...(m.iconRatio !== undefined ? { iconRatio: round(m.iconRatio) } : {}),
        ...(c.control ? { control: c.control } : {}),
        ...(c.drawn ? { drawn: c.drawn } : {}),
      },
    },
    screenshot: true,
  });
}

async function reportStateChange(
  run: VisualRun,
  c: NonTextCandidate,
  shot: ControlShot,
  other: RgbaImage,
): Promise<void> {
  const s = stateChange(shot.img, other, shot.local);
  const shortSide = Math.min(shot.local.width, shot.local.height);
  if (!detectStateChangeContrast({ ...s, shortSide })) return;
  const what = controlName(c);
  const change =
    c.kind === 'slider'
      ? `Moving this ${what} from one end to the other`
      : `Checking or unchecking this ${what}`;
  const effect =
    c.kind === 'slider'
      ? 'where it is set'
      : c.control === 'switch'
        ? 'whether it is on'
        : 'whether it is checked';
  await run.emit(stateChangeContrastRule, {
    selector: c.selector,
    message: `${change} changes ${s.changed} pixels, and ${s.strong ? `only ${s.strong}` : 'none'} of them by 3:1 or more (the most is ${round(s.maxContrast)}:1). People with low vision may not see ${effect}.`,
    evidence: {
      data: {
        method: 'real-pixel',
        threshold: 3,
        changedPixels: s.changed,
        strongPixels: s.strong,
        maxChangeRatio: round(s.maxContrast),
        ...(c.control ? { control: c.control } : {}),
        ...(c.drawn ? { drawn: c.drawn } : {}),
      },
    },
    screenshot: true,
  });
}

async function captureControl(page: Page, c: NonTextCandidate): Promise<ControlShot | undefined> {
  const view = await page.evaluate((id) => window.__ca11yVisual.controlView(id), c.id);
  if (!view) return undefined;
  // A box drawn by ::before / ::after sits at an offset from its element.
  const p = c.pseudo;
  const box = p
    ? { x: view.box.x + p.x, y: view.box.y + p.y, width: p.width, height: p.height }
    : view.box;
  const clip = viewportClip(box, NON_TEXT_PAD, view.bounds);
  if (!clip) return undefined;
  const img = await viewportShot(page, clip);
  const scale = img.width / clip.width;
  if (Math.abs(scale - 1) > 0.01) return undefined; // Pixel math assumes deviceScaleFactor 1.
  const local: Box = {
    x: Math.round(box.x - clip.x),
    y: Math.round(box.y - clip.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
  return { img, clip, local, view };
}

/** The same area with the native control in its other state, put back right after. */
async function captureOtherState(
  page: Page,
  id: number,
  clip: Box,
): Promise<RgbaImage | undefined> {
  try {
    const flipped = await page.evaluate((i) => window.__ca11yVisual.flipState(i), id);
    return flipped ? await viewportShot(page, clip) : undefined;
  } finally {
    await page.evaluate(() => window.__ca11yVisual.restoreState());
  }
}

/** The color of the label area right above a borderless field: the median of its pixels. */
async function labelAreaColor(
  page: Page,
  label: Box,
  shot: ControlShot,
): Promise<Rgba | undefined> {
  const box = {
    x: shot.view.box.x + label.x,
    y: shot.view.box.y + label.y,
    width: label.width,
    height: label.height,
  };
  const clip = viewportClip(box, 0, shot.view.bounds);
  if (!clip) return undefined;
  const img = await viewportShot(page, clip);
  const pixels: Rgba[] = [];
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) pixels.push(pixelAt(img, x, y));
  return medianColor(sampleEvenly(pixels, 4000));
}
