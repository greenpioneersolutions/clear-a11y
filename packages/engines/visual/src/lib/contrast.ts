import type { Page } from '@clear-a11y/browser';
import type { RuleMeta } from '@clear-a11y/core';
import {
  contrastOverBackgroundRule,
  detectContrastOverBackground,
} from '../rules/contrast-over-background.js';
import {
  detectGeneratedTextContrast,
  generatedTextContrastRule,
} from '../rules/generated-text-contrast.js';
import { detectNonTextContrast, nonTextContrastRule } from '../rules/non-text-contrast.js';
import {
  detectPlaceholderContrast,
  placeholderContrastRule,
} from '../rules/placeholder-contrast.js';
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
import {
  contrastRatio,
  NON_TEXT_CONTRAST_THRESHOLD,
  parseCssColor,
  type Rgba,
  textContrastThreshold,
} from './color.js';
import { round, type EmitInput, type VisualRun } from './context.js';
import { boundaryFix, contrastFix, type ContrastFixInput } from './contrast-fix.js';
import {
  ADAPTIVE_FACTOR,
  candidateRank,
  extraTimeUntil,
  type MeasureWindow,
  mayMeasure,
  measureWindowClosed,
  planContrast,
  settleTimeUntil,
} from './contrast-plan.js';
import {
  type BoundaryColorSource,
  borderColorSource,
  colorSource,
  readMatchedStyles,
} from './matched-styles.js';
import { type ColorSuggestion, suggestTextColor, toHex } from './suggest-color.js';
import type { Box } from './geometry.js';
import {
  diffMask,
  fillContrast,
  glyphBackgrounds,
  glyphContrast,
  glyphsOnFill,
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
  outerRing,
  outerRingWidth,
  sideSpan,
  stateChange,
} from './non-text.js';
import {
  FRAME_WINDOW_MS,
  type FrameCapture,
  frameEvidence,
  MAX_MOVING_CANDIDATES,
  measureMovingFrames,
  type MovingMeasure,
  movingCandidates,
  movingTimeUntil,
} from './moving-frames.js';
import { decodePng } from './png.js';
import type { ContrastCandidate, ContrastCandidates, HidePart, NonTextCandidate } from './probe.js';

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

/**
 * Hides the text caret for a capture. Playwright's own `caret: 'hide'` sets an inline caret-color
 * on every field and clears it afterwards, which leaves an empty `style=""` on fields that had no
 * style attribute; a style sheet that Playwright adds for the shot and removes after it doesn't.
 */
const HIDE_CARET = 'input, textarea, [contenteditable] { caret-color: transparent !important; }';

/**
 * A region of the viewport as it is on screen, in viewport coordinates. `animations: 'allow'`
 * captures an animation frame the caller paused (#188); Playwright's default here, `'disabled'`,
 * cancels infinite animations for the shot and restarts them afterwards.
 */
export async function viewportShot(
  page: Page,
  clip: Box,
  animations: 'allow' | 'disabled' = 'disabled',
): Promise<RgbaImage> {
  return decodePng(
    await page.screenshot({ clip, animations, caret: 'initial', style: HIDE_CARET }),
  );
}

/**
 * Runs `measure` with the page's scroll positions saved, and puts them back afterwards: the window
 * and every element that scrolls inside itself (a dialog, a list), because each text element or
 * control is scrolled into view to be captured where people see it. Later checks then start
 * from the page as it was.
 */
export async function withScrollRestored(page: Page, measure: () => Promise<void>): Promise<void> {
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
 * after the cap (the probe's per-kind limit, or the configured number and its adaptive extra,
 * `planContrast`). `incomplete`: visible text the measurement can't handle (outlined text, a fill
 * drawn over a clipped background, a color it can't read). Each is reported for both text rules,
 * because a skipped element may be text or a symbol, and for the placeholder and generated-text
 * rules when the cap left candidates.
 */
export function contrastGaps(
  found: Pick<ContrastCandidates, 'truncated' | 'unmeasured'>,
  unreadableColors: number,
): { reason: 'cap' | 'incomplete'; ruleId: string }[] {
  const ruleIds = [contrastOverBackgroundRule.id, symbolContrastRule.id];
  const out: { reason: 'cap' | 'incomplete'; ruleId: string }[] = [];
  if (found.unmeasured > 0 || unreadableColors > 0)
    out.push(...ruleIds.map((ruleId) => ({ reason: 'incomplete' as const, ruleId })));
  if (found.truncated)
    out.push(
      ...[...ruleIds, placeholderContrastRule.id, generatedTextContrastRule.id].map((ruleId) => ({
        reason: 'cap' as const,
        ruleId,
      })),
    );
  return out;
}

async function measureTextContrast(run: VisualRun): Promise<void> {
  const { page } = run.ctx;
  const base = run.config.maxContrastCandidates;
  const found: ContrastCandidates = await page.evaluate(
    (limit) => window.__ca11yVisual.contrastCandidates(limit),
    base * ADAPTIVE_FACTOR,
  );
  // One candidate per color pair first, copies measured once, kinds in order (#188).
  const plan = planContrast(found.candidates);
  const start = Date.now();
  const timeLeft = run.timeLeft();
  // Text axe asks about gets more room past the configured number than the other kinds (#574).
  const limits: MeasureWindow = {
    base,
    extraUntil: extraTimeUntil(start, timeLeft),
    settleUntil: settleTimeUntil(start, timeLeft),
  };
  const pending: PendingReport[] = [];
  let unreadableColors = 0;
  let truncated = found.truncated;
  let measured = 0;
  // Text over something that moves (video, a carousel, an animated gradient) is measured in
  // several stepped frames instead of one shot (#188 lead 3), within its own share of the time.
  // Looked up once, when the first candidate is really measured: a pass the budget stops before
  // its first measurement reads nothing more from the page.
  let moving: Set<number> | undefined;
  const findMoving = async (): Promise<Set<number>> => {
    const ids = plan.order
      .filter(({ candidate: c }) => !c.part && !c.symbols)
      .map(({ candidate: c }) => c.id);
    if (!ids.length) return new Set();
    const found: unknown = await page
      .evaluate(movingCandidates, { ids, max: MAX_MOVING_CANDIDATES, windowMs: FRAME_WINDOW_MS })
      .catch(() => []);
    return new Set(Array.isArray(found) ? (found as number[]) : []);
  };
  const movingUntil = movingTimeUntil(start, timeLeft);
  try {
    for (const { candidate: c, copies } of plan.order) {
      const fg = c.part === 'gradient' ? undefined : parseCssColor(c.color);
      if (c.part !== 'gradient') {
        if (!fg) unreadableColors += 1 + copies.length;
        // A candidate skipped anyway is not work the budget cut, so check that first.
        if (!fg || fg.a === 0) continue;
      }
      const now = Date.now();
      if (!mayMeasure(measured, candidateRank(c), now, limits)) {
        truncated = true;
        // A closed window for one kind may leave room for another further on in the plan.
        if (measureWindowClosed(measured, now, limits)) break;
        continue;
      }
      if (run.outOfTime(2_000)) {
        run.ctx.log.debug('engine-visual: contrast budget exhausted', {
          remaining: plan.order.length - measured,
        });
        break;
      }
      measured++;
      // About 18 screenshots: not started when the run is close to its end.
      const framesFit = Date.now() < movingUntil && run.timeLeft() > 8_000;
      moving ??= await findMoving();
      if (fg && !copies.length && moving.has(c.id) && framesFit) {
        const frames = await measureMovingFrames(
          run,
          textContrastThreshold(c.fontSize, c.fontWeight),
          true,
          frameCapture(page, c, fg),
        ).catch((err: unknown) => {
          run.ctx.log.debug('engine-visual: moving background frames failed', {
            selector: c.selector,
            error: String(err),
          });
          return undefined;
        });
        // A background that is the same in every frame, or frames that couldn't be taken: the
        // single shot measures it, as before.
        if (frames && frames !== 'static') {
          const screenshot = frames.png
            ? await run.saveShot(
                `${contrastOverBackgroundRule.id.replace('/', '-')}-frame`,
                frames.png,
              )
            : undefined;
          settleMoving(run, c, frames, pending, screenshot);
          continue;
        }
      }
      const m = await measureCandidate(run, c, fg);
      if (!m) continue;
      settle(run, c, m, pending);
      // Same colors over the same solid background: the same contrast (`sameAs`).
      for (const copy of copies) settle(run, copy, m, pending, c.selector);
    }
  } finally {
    // Text left unmeasured is a gap, not a silent pass (ADR 0026, #188).
    for (const gap of contrastGaps({ truncated, unmeasured: found.unmeasured }, unreadableColors))
      run.ctx.reportIncomplete?.(gap.reason, { ruleId: gap.ruleId });
  }
  await reportContrast(run, pending);
}

/** What one capture of a candidate gave. */
export interface Measured {
  glyphs: GlyphContrast | undefined;
  /** The capture covered all of the text and enough glyph pixels (`isVerifiedPass`). */
  complete: boolean;
  /** The text color, when it has one (not gradient text). */
  fg?: Rgba;
  /** The background colors under a sample of the glyph pixels, for a suggested color. */
  backgrounds: Rgba[];
}

/** Takes a shot of `clip` with part of the candidate hidden (`part`), and shows it again. */
export async function hiddenShot(
  page: Page,
  id: number,
  part: HidePart | undefined,
  clip: Box,
  animations: 'allow' | 'disabled' = 'disabled',
): Promise<RgbaImage> {
  await page.evaluate(({ id, part }) => window.__ca11yVisual.setHidden(id, true, part), {
    id,
    part,
  });
  try {
    return await viewportShot(page, clip, animations);
  } finally {
    await page.evaluate(({ id, part }) => window.__ca11yVisual.setHidden(id, false, part), {
      id,
      part,
    });
  }
}

/**
 * Captures one candidate and measures its glyph pixels against the real pixels behind them.
 * Text, placeholders and generated text: shown, then with only that part's glyphs transparent;
 * the difference is the glyph mask, the second shot the background under every glyph pixel, and
 * the known color (with opacity) is composited over it. Gradient text (#188): the background with
 * the text's own background removed, the glyphs in magenta (where they are, even where the
 * gradient matches the page), and the gradient over the whole box (the fill of each glyph pixel).
 */
async function measureCandidate(
  run: VisualRun,
  c: ContrastCandidate,
  fg: Rgba | undefined,
): Promise<Measured | undefined> {
  const { page } = run.ctx;
  const at = await page.evaluate(
    ({ id, part }) => ({
      text: window.__ca11yVisual.textViewportBox(id, part),
      viewport: window.__ca11yVisual.viewportSize(),
      // Text in a frame is only seen through the frame: capture no more than that.
      frame: window.__ca11yVisual.frameBounds(id),
    }),
    { id: c.id, part: c.part },
  );
  const clip = at.text && clampClip(at.text, 2, at.viewport, MAX_CLIP, at.frame);
  if (!at.text || !clip) return undefined;
  if (c.part === 'gradient') {
    const hidden = await hiddenShot(page, c.id, 'gradient', clip);
    const marked = await hiddenShot(page, c.id, 'mask', clip);
    const fill = await hiddenShot(page, c.id, 'unclip', clip);
    if (marked.width !== hidden.width || marked.height !== hidden.height) return undefined;
    const glyphs = fillContrast(diffMask(marked, hidden), fill, hidden);
    return { glyphs, complete: isVerifiedPass(glyphs, clip, at.text), backgrounds: [] };
  }
  if (!fg) return undefined;
  return captureText(page, c, fg, clip, at.text);
}

/**
 * Text with a known color: shown, then with only that part's glyphs transparent. The difference
 * is the glyph mask, the second shot the background under every glyph pixel.
 */
async function captureText(
  page: Page,
  c: ContrastCandidate,
  fg: Rgba,
  clip: Box,
  text: Box,
  animations: 'allow' | 'disabled' = 'disabled',
): Promise<(Measured & { hidden: RgbaImage }) | undefined> {
  const shown = await viewportShot(page, clip, animations);
  const hidden = await hiddenShot(page, c.id, c.part, clip, animations);
  if (shown.width !== hidden.width || shown.height !== hidden.height) return undefined;
  const diff = diffMask(shown, hidden);
  const fill = c.ownFill ? parseCssColor(c.ownFill) : undefined;
  const mask = c.ownFill ? (fill ? glyphsOnFill(diff, hidden, fill) : []) : diff;
  const glyphs = glyphContrast(mask, hidden, fg, c.opacity);
  return {
    glyphs,
    complete: isVerifiedPass(glyphs, clip, text),
    fg,
    backgrounds: glyphBackgrounds(mask, hidden),
    hidden,
  };
}

/**
 * The candidate's own text as the page shows it now, for one frame of a moving background
 * (#188): animations are captured as the caller paused them.
 */
function frameCapture(page: Page, c: ContrastCandidate, fg: Rgba): FrameCapture {
  return async () => {
    const at = await page.evaluate(
      ({ id }) => ({
        text: window.__ca11yVisual.textViewportBox(id),
        viewport: window.__ca11yVisual.viewportSize(),
      }),
      { id: c.id },
    );
    const clip = at.text && clampClip(at.text, 2, at.viewport);
    if (!at.text || !clip) return undefined;
    const m = await captureText(page, c, fg, clip, at.text, 'allow');
    return m ? { ...m, text: at.text } : undefined;
  };
}

const measurement = (m: GlyphContrast) => ({
  method: 'real-pixel',
  median: round(m.median),
  p10: round(m.p10),
  worst: round(m.worst),
  glyphPixels: m.samples,
});

/** A finding waiting for the CSS rules behind its color (one CDP read for all of them). */
interface PendingReport {
  rule: RuleMeta;
  c: ContrastCandidate;
  input: Omit<EmitInput, 'fix'>;
  fix: Omit<ContrastFixInput, 'source'>;
}

/**
 * Pure: the passing color nearest to the measured one, for text with a known color. When the
 * element is faded so far that no color works (a placeholder at `opacity: 0.2`), the color that
 * works once the opacity is removed.
 */
export function suggestionFor(
  c: Pick<ContrastCandidate, 'opacity'>,
  m: Pick<Measured, 'fg' | 'backgrounds'>,
  threshold: number,
): ColorSuggestion | undefined {
  if (!m.fg) return undefined;
  const input = { color: m.fg, backgrounds: m.backgrounds, threshold };
  const faded = suggestTextColor({ ...input, opacity: c.opacity });
  if (faded || c.opacity >= 1) return faded;
  const opaque = suggestTextColor({ ...input, opacity: 1 });
  return opaque ? { ...opaque, withoutOpacity: round(c.opacity) } : undefined;
}

const suggestionData = (s: ColorSuggestion | undefined) =>
  s ? { suggestedColor: s.hex, suggestedRatio: s.ratio } : {};

/**
 * Turns one measurement into a verified pass or a pending finding for `c`. `sameAs` is set when
 * `c` takes the measurement of the candidate with that selector (same colors, same solid
 * background), and is shown in the evidence.
 */
function settle(
  run: VisualRun,
  c: ContrastCandidate,
  m: Measured,
  pending: PendingReport[],
  sameAs?: string,
): void {
  if (!m.glyphs) return;
  if (c.symbols) settleSymbol(run, c, m, m.glyphs, pending, sameAs);
  else settleText(run, c, m, m.glyphs, pending, sameAs);
}

/** Where the text's background comes from, in words. */
const whereText = (reason: ContrastCandidate['reason']) =>
  reason === 'background-image'
    ? 'a background image or gradient'
    : reason === 'obscured'
      ? 'a background partly covered by another element'
      : reason === 'overlap'
        ? 'an overlapping element'
        : 'its background';

/**
 * SC 1.4.3 for text axe can't settle (a background that is not one solid color), gradient text,
 * placeholders and `::before`/`::after` text (#188).
 */
function settleText(
  run: VisualRun,
  c: ContrastCandidate,
  m: Measured,
  measured: GlyphContrast,
  pending: PendingReport[],
  sameAs: string | undefined,
): void {
  const threshold = textContrastThreshold(c.fontSize, c.fontWeight);
  const rule =
    c.part === 'placeholder'
      ? placeholderContrastRule
      : c.part === 'before' || c.part === 'after'
        ? generatedTextContrastRule
        : contrastOverBackgroundRule;
  const tier =
    rule === placeholderContrastRule
      ? detectPlaceholderContrast(measured, threshold)
      : rule === generatedTextContrastRule
        ? detectGeneratedTextContrast(measured, threshold, c.text)
        : detectContrastOverBackground(measured, threshold);
  const kind = c.part ? { part: c.part } : {};
  const same = sameAs ? { sameColorsAs: sameAs } : {};
  if (!tier) {
    // ADR 0003: a complete real-pixel pass settles axe's "background could not be determined".
    // Only for the element's own text: axe asks nothing about placeholders or generated text,
    // and a pass for those must not settle a question about the element's own text.
    if (m.complete && (!c.part || c.part === 'gradient')) {
      run.ctx.recordPass?.({
        ruleId: contrastOverBackgroundRule.id,
        wcag: contrastOverBackgroundRule.wcag,
        selector: c.selector,
        evidence: {
          data: {
            ...measurement(measured),
            threshold,
            color: c.part === 'gradient' ? (c.fill ?? '') : c.color,
            background: c.reason,
            ...kind,
          },
        },
      });
    }
    return;
  }
  const where = whereText(c.reason);
  const what =
    c.part === 'placeholder'
      ? `The placeholder "${c.text}"`
      : c.part === 'before' || c.part === 'after'
        ? `The text "${c.text}" added with CSS ::${c.part}`
        : c.part === 'gradient'
          ? `Gradient text "${c.text}"`
          : `Text "${c.text}" over ${where}`;
  const against =
    c.part === 'gradient'
      ? 'between its fill and the real pixels behind it'
      : 'against the real pixels behind it';
  const message =
    tier === 'violation'
      ? `${what} has a median contrast of ${round(measured.median)}:1 ${against} (needs ${threshold}:1). Most of it is hard to read for people with low vision.`
      : `Part of ${what.charAt(0).toLowerCase()}${what.slice(1)} drops to ${round(measured.p10)}:1 ${against} (needs ${threshold}:1), although the median is ${round(measured.median)}:1.`;
  const suggestion = suggestionFor(c, m, threshold);
  pending.push({
    rule,
    c,
    input: {
      selector: c.selector,
      tier,
      message,
      evidence: {
        data: {
          ...measurement(measured),
          threshold,
          color: c.part === 'gradient' ? '' : c.color,
          ...(c.part === 'gradient' ? { fill: c.fill ?? '' } : {}),
          fontSize: c.fontSize,
          fontWeight: c.fontWeight,
          background: c.reason,
          ...kind,
          ...suggestionData(suggestion),
          ...same,
        },
      },
      screenshot: true,
    },
    fix: {
      threshold,
      worst: round(measured.worst),
      ...(c.part ? { part: c.part } : {}),
      ...(suggestion ? { suggestion } : {}),
    },
  });
}

/**
 * SC 1.4.3 for text over a moving background (#188 lead 3), from its frames: a `violation` when
 * every stepped frame fails, `likely` when some do (`detectContrastOverMovingBackground`), and a
 * verified pass (ADR 0003) when every frame was captured whole and passes, which settles axe's
 * question about the element the same way a single shot does. The evidence lists each frame's
 * ratios; the numbers at the top are the worst frame's, and so is the crop.
 */
function settleMoving(
  run: VisualRun,
  c: ContrastCandidate,
  m: MovingMeasure,
  pending: PendingReport[],
  screenshot: string | undefined,
): void {
  const threshold = textContrastThreshold(c.fontSize, c.fontWeight);
  const { verdict } = m;
  const worst = verdict.worst === undefined ? undefined : m.frames[verdict.worst];
  if (!worst?.glyphs) return;
  const frames = frameEvidence(m);
  if (!verdict.tier) {
    if (m.frames.every((f) => f.complete)) {
      run.ctx.recordPass?.({
        ruleId: contrastOverBackgroundRule.id,
        wcag: contrastOverBackgroundRule.wcag,
        selector: c.selector,
        evidence: {
          data: {
            ...measurement(worst.glyphs),
            threshold,
            color: c.color,
            background: c.reason,
            ...frames,
          },
        },
      });
    }
    return;
  }
  const count = m.frames.length;
  const seconds = FRAME_WINDOW_MS / 1000;
  const where = whereText(c.reason);
  const best = Math.max(...m.frames.map((f) => f.glyphs?.median ?? 0));
  const message =
    verdict.tier === 'violation'
      ? `Text "${c.text}" over ${where} that moves has a median contrast under ${threshold}:1 in all ${count} frames measured over ${seconds} seconds of its animation (from ${round(worst.glyphs.median)}:1 to ${round(best)}:1 against the real pixels behind it). Whichever frame people with low vision see, most of the text is hard to read.`
      : `Text "${c.text}" over ${where} that moves drops below ${threshold}:1 in ${verdict.failing} of ${count} frames measured over ${seconds} seconds (the worst, ${round(worst.atMs / 1000, 1)} seconds in, has a median of ${round(worst.glyphs.median)}:1 against the real pixels behind it). People with low vision can't read it while those frames show.${m.controlled ? '' : ' Part of the motion runs on a clock the engine cannot step (a script or a canvas), so these frames were sampled as they played.'}`;
  // A color that passes over every frame's background, not only the worst one's.
  const fg = parseCssColor(c.color);
  const backgrounds = sampleEvenly(
    m.frames.flatMap((f) => f.backgrounds),
    2000,
  );
  const suggestion = suggestionFor(c, { ...(fg ? { fg } : {}), backgrounds }, threshold);
  pending.push({
    rule: contrastOverBackgroundRule,
    c,
    input: {
      selector: c.selector,
      tier: verdict.tier,
      message,
      evidence: {
        ...(screenshot ? { screenshot } : {}),
        data: {
          ...measurement(worst.glyphs),
          threshold,
          color: c.color,
          fontSize: c.fontSize,
          fontWeight: c.fontWeight,
          background: c.reason,
          ...frames,
          ...suggestionData(suggestion),
        },
      },
      // The crop at emit time would show whichever frame is on screen then.
      screenshot: !screenshot,
    },
    fix: {
      threshold,
      worst: round(worst.glyphs.worst),
      ...(suggestion ? { suggestion } : {}),
    },
  });
}

/**
 * Content that is only symbols (an arrow link, a check mark) on any background, or one letter used
 * as an icon (a close button's "X" named "Close", ACT afw4f7 Passed Example 7). WCAG counts
 * characters used as symbols as non-text content (Understanding 1.4.3 and 1.4.11, "symbolic or
 * graphical text characters"), so the bar is 1.4.11's 3:1. A complete measurement at 3:1 or more
 * is recorded as a pass for 1.4.3 and 1.4.11 (ADR 0003), which settles axe's open "only non-text
 * characters" question for the element; under 3:1 it is reported as visual/symbol-contrast.
 */
function settleSymbol(
  run: VisualRun,
  c: ContrastCandidate,
  m: Measured,
  measured: GlyphContrast,
  pending: PendingReport[],
  sameAs: string | undefined,
): void {
  const alone = c.symbols?.alone ?? false;
  const iconLetter = c.symbols?.iconLetter ?? false;
  const what = iconLetter ? 'letter' : 'symbol';
  const data = {
    ...measurement(measured),
    threshold: SYMBOL_THRESHOLD,
    content: 'symbols',
    ...(iconLetter ? { iconLetter: true } : {}),
    color: c.color,
    background: c.reason,
    ...(sameAs ? { sameColorsAs: sameAs } : {}),
  };
  if (symbolMeetsContrast(measured)) {
    if (m.complete) {
      run.ctx.recordPass?.({
        ruleId: symbolContrastRule.id,
        wcag: ['1.4.3', ...symbolContrastRule.wcag],
        selector: c.selector,
        evidence: { data },
      });
    }
    return;
  }
  const tier = detectSymbolContrast(measured, { text: c.text, alone, iconLetter });
  if (!tier) return;
  const suggestion = suggestionFor(c, m, SYMBOL_THRESHOLD);
  pending.push({
    rule: symbolContrastRule,
    c,
    input: {
      selector: c.selector,
      tier,
      message:
        tier === 'likely'
          ? `The ${what} "${c.text}" is all this element shows${iconLetter ? ', used as an icon (the accessible name says something else)' : ''}, and it reaches only ${round(measured.median)}:1 against the pixels behind it (needs ${SYMBOL_THRESHOLD}:1). People with low vision may not see it or what it means.`
          : `The ${what} "${c.text}" ${measured.median < SYMBOL_THRESHOLD ? `reaches only ${round(measured.median)}:1` : `drops to ${round(measured.p10)}:1 over part of its background`} against the pixels behind it (needs ${SYMBOL_THRESHOLD}:1 when it is needed to understand the content or use the control).`,
      ...(tier === 'needs-review'
        ? {
            question: `Is the ${what} "${c.text}" needed to understand the content or use the control (not only decoration)? If yes, it needs 3:1 contrast against its background.`,
          }
        : {}),
      evidence: {
        data: { ...data, fontSize: c.fontSize, alone, ...suggestionData(suggestion) },
      },
      screenshot: true,
    },
    fix: { threshold: SYMBOL_THRESHOLD, symbols: true, ...(suggestion ? { suggestion } : {}) },
  });
}

/**
 * Emits the pending contrast findings, each with a fix that names a passing color and the CSS
 * rule that sets the color now (#188). The rules come from one CDP read for all of them
 * (`CSS.getMatchedStylesForNode`); placeholders and gradient text get the suggestion only.
 */
async function reportContrast(run: VisualRun, pending: PendingReport[]): Promise<void> {
  if (!pending.length) return;
  const ids = pending
    .filter((r) => r.c.part !== 'placeholder' && r.c.part !== 'gradient')
    .map((r) => r.c.id);
  const sources = await readMatchedStyles(run.ctx.page, ids, (matched, sheets) => ({
    own: colorSource(matched, sheets),
    before: colorSource(matched, sheets, 'before'),
    after: colorSource(matched, sheets, 'after'),
  }));
  for (const r of pending) {
    const found = sources.get(r.c.id);
    const source =
      r.c.part === 'before' ? found?.before : r.c.part === 'after' ? found?.after : found?.own;
    const usable = r.c.part !== 'placeholder' && r.c.part !== 'gradient' ? source : undefined;
    const data = r.input.evidence?.data ?? {};
    await run.emit(r.rule, {
      ...r.input,
      evidence: {
        ...r.input.evidence,
        data: {
          ...data,
          ...(usable
            ? {
                colorRule: {
                  selector: usable.selector,
                  property: usable.property,
                  value: usable.value,
                  ...(usable.source ? { source: usable.source } : {}),
                  ...(usable.sheet ? { sheet: usable.sheet } : {}),
                  ...(usable.inherited ? { inherited: true } : {}),
                },
              }
            : {}),
        },
      },
      fix: contrastFix({ ...r.fix, ...(usable ? { source: usable } : {}) }),
    });
  }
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
 * sampled at the middle of each side, where its circle touches the box. A ring drawn with
 * `box-shadow` (`0 0 0 2px #555`, #194) is read as part of the border: its rows count as "on"
 * the boundary, and "outside" is sampled 2px beyond the ring.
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
  const ring = Math.ceil(outerRingWidth(c.boxShadow));
  const [hx0, hx1] = sideSpan(x0, x1, c.radius?.x);
  const [vy0, vy1] = sideSpan(y0, y1, c.radius?.y);
  const h = (y: number) => lineSamples(img, { x: hx0, y }, { x: hx1, y });
  const v = (x: number) => lineSamples(img, { x, y: vy0 }, { x, y: vy1 });
  /** Every pixel row/column inside the border (inset, outset and native painting differ). */
  const within = (bw: number, line: (i: number) => ReturnType<typeof h>) => [
    ...Array.from({ length: Math.max(1, Math.ceil(bw)) }, (_, i) => line(i)),
    // The ring's rows, just outside the border box (`line(-1)` is the first row outside).
    ...Array.from({ length: ring }, (_, i) => line(-1 - i)),
  ];
  const sides = [
    {
      out: h(y0 - ring - 2),
      on: within(top, (i) => h(y0 + i)),
      fill: h(y0 + Math.ceil(top) + 2),
    },
    {
      out: v(x1 + ring + 2),
      on: within(right, (i) => v(x1 - i)),
      fill: v(x1 - Math.ceil(right) - 2),
    },
    {
      out: h(y1 + ring + 2),
      on: within(bottom, (i) => h(y1 - i)),
      fill: h(y1 - Math.ceil(bottom) - 2),
    },
    {
      out: v(x0 - ring - 2),
      on: within(left, (i) => v(x0 + i)),
      fill: v(x0 + Math.ceil(left) + 2),
    },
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

/** The cue of a control's boundary whose color a fix changes (#194 item 5). */
export interface BoundaryCue {
  /** The border side with the best contrast, or the `box-shadow` ring drawn as the border. */
  side: Side | 'ring';
  /** Its color now: the computed border or ring color, else the color seen on screen. */
  color: Rgba;
}

/**
 * Pure (#194 item 5): for a form field or a custom checkbox, radio button or switch, the border
 * side (or ring) a fix should recolor: the measured side with a visible border and the best
 * contrast (an underline-only field: its bottom), else a `box-shadow` ring. Undefined for icon
 * buttons and sliders, whose cue is what is drawn inside, and for a control with neither.
 */
export function boundaryCue(
  c: NonTextCandidate,
  m: Pick<NonTextMeasure, 'measured' | 'sideRatios' | 'borderSeen'>,
): BoundaryCue | undefined {
  if (c.kind !== 'input' && c.kind !== 'toggle') return undefined;
  let best: { side: Side; ratio: number; seen: Rgba } | undefined;
  m.measured.forEach((side, i) => {
    const seen = m.borderSeen[i];
    if (c.borders[side] < 1 || !seen) return;
    const computed = parseCssColor(c.borderColors[side]);
    if (computed && computed.a <= 0) return;
    const ratio = m.sideRatios[i] ?? 0;
    if (!best || ratio > best.ratio) best = { side, ratio, seen };
  });
  if (best) {
    const computed = parseCssColor(c.borderColors[best.side]);
    return { side: best.side, color: computed ?? best.seen };
  }
  const ring = outerRing(c.boxShadow);
  return ring.width > 0 && ring.color ? { side: 'ring', color: ring.color } : undefined;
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

/**
 * Padding around a control's border box: room for the samples just outside it, plus the width
 * of a `box-shadow` ring (#194), which the samples step over.
 */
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
  if (m) await reportBoundary(run, c, m, shot, blurred);
  if (other) await reportStateChange(run, c, shot, other);
}

async function reportBoundary(
  run: VisualRun,
  c: NonTextCandidate,
  m: NonTextMeasure,
  shot: ControlShot,
  /** Focus was in the control (put back now): its `:focus` rules would be read as its look. */
  focused = false,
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
  const ring = outerRingWidth(c.boxShadow);
  const message =
    c.kind === 'slider'
      ? `This slider has no part with 3:1 contrast: its track and thumb reach at most ${round(m.iconRatio ?? 1)}:1 against the page. People with low vision may not see the slider or where it is set.`
      : `This ${what} has no visual cue with 3:1 contrast: its border${ring ? ' (with its box-shadow ring)' : ''} reaches ${round(Math.max(1, ...m.sideRatios))}:1 and its fill ${round(m.fillRatio)}:1 against the page${m.iconRatio !== undefined ? `, ${c.kind === 'toggle' ? 'what is drawn inside it' : 'its icon'} ${round(m.iconRatio)}:1` : ''}. People with low vision may not see the control.`;
  const fix = await boundaryFixFor(run, c, m, what, focused);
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
        ...(ring ? { ringWidth: ring } : {}),
        ...(c.control ? { control: c.control } : {}),
        ...(c.drawn ? { drawn: c.drawn } : {}),
        ...(fix?.data ?? {}),
      },
    },
    ...(fix ? { fix: fix.text } : {}),
    screenshot: true,
  });
}

/**
 * The fix of a field or custom toggle boundary finding (#194 item 5): the nearest border (or
 * ring) color of the same hue with 3:1 against the page next to it, and the CSS rule that sets the
 * color now, read through CDP (`CSS.getMatchedStylesForNode`). A box drawn by `::before`/`::after`,
 * and a control that had focus (its `:focus` rules match again now), get the suggestion only. Undefined for icon buttons and sliders (the rule's general fix).
 */
async function boundaryFixFor(
  run: VisualRun,
  c: NonTextCandidate,
  m: NonTextMeasure,
  what: string,
  focused: boolean,
): Promise<{ text: string; data: Record<string, unknown> } | undefined> {
  if (c.kind !== 'input' && c.kind !== 'toggle') return undefined;
  const cue = boundaryCue(c, m);
  const outside = toHex(m.outside);
  if (!cue) return { text: boundaryFix({ what, part: 'border', outside }), data: {} };
  const suggestion = suggestTextColor({
    color: cue.color,
    opacity: 1,
    backgrounds: [m.outside],
    threshold: NON_TEXT_CONTRAST_THRESHOLD,
  });
  let source: BoundaryColorSource | undefined;
  if (c.drawn !== 'pseudo' && !focused) {
    const found = await readMatchedStyles(run.ctx.page, [c.id], (matched, sheets) =>
      borderColorSource(matched, sheets, cue.side),
    );
    source = found.get(c.id);
  }
  const part = cue.side === 'ring' ? 'ring' : 'border';
  return {
    text: boundaryFix({
      what,
      part,
      outside,
      ...(suggestion ? { suggestion } : {}),
      ...(source ? { source } : {}),
    }),
    data: {
      ...(suggestion ? { suggestedColor: suggestion.hex } : {}),
      ...(source
        ? {
            colorRule: {
              selector: source.selector,
              property: source.property,
              value: source.value,
              ...(source.source ? { source: source.source } : {}),
              ...(source.sheet ? { sheet: source.sheet } : {}),
            },
          }
        : {}),
    },
  };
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
  const pad = NON_TEXT_PAD + Math.ceil(outerRingWidth(c.boxShadow));
  const clip = viewportClip(box, pad, view.bounds);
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
