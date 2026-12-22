import type { Page } from '@clear-a11y/browser';
import type { Tier } from '@clear-a11y/core';
import { detectContrastOverBackground } from '../rules/contrast-over-background.js';
import {
  controlTier,
  detectHoverFocusTextContrast,
  hoverFocusTextContrastRule,
  type InteractionState,
} from '../rules/hover-focus-text-contrast.js';
import { parseCssColor, type Rgba, textContrastThreshold } from './color.js';
import { round, type VisualRun } from './context.js';
import {
  clampClip,
  hiddenShot,
  suggestionFor,
  viewportShot,
  withScrollRestored,
} from './contrast.js';
import { contrastFix } from './contrast-fix.js';
import type { Box } from './geometry.js';
import { settle } from './hover.js';
import { diffMask, glyphBackgrounds, glyphContrast, type GlyphContrast } from './pixels.js';
import type { StateTextCandidate, StateTextStyle } from './probe.js';

/** Controls the probe looks at per page view, before planning (one page evaluation). */
const SCAN_LIMIT = 300;
/** Share of the time left when the check starts that it may use, and its ceiling in ms. */
export const STATE_SHARE = 0.2;
export const STATE_MAX_MS = 15_000;
/** Longest wait for a hover or focus style to paint (transitions are switched off meanwhile). */
const SETTLE_MS = 300;
/** Where the pointer waits while the resting and focused looks are read. */
const POINTER_PARK = { x: 1, y: 1 };

/** The controls to measure, in order, and how many style groups the cap left out. */
export interface StatePlan {
  order: StateTextCandidate[];
  /** Style groups (distinct `styleKey`s) with no control measured: a gap (ADR 0026 `cap`). */
  groupsLeft: number;
}

/**
 * Pure: the measuring order. One control of each resting style (`styleKey`: the same tag, classes,
 * role, text colors and backgrounds) first, in page order, so a navigation of thirty links in one
 * style still leaves room for the buttons; the repeats follow. At most `max`.
 */
export function planStateTriggers(
  candidates: readonly StateTextCandidate[],
  max: number,
): StatePlan {
  const seen = new Set<string>();
  const first: StateTextCandidate[] = [];
  const repeats: StateTextCandidate[] = [];
  for (const c of candidates) {
    (seen.has(c.styleKey) ? repeats : first).push(c);
    seen.add(c.styleKey);
  }
  const n = Math.max(0, max);
  return { order: [...first, ...repeats].slice(0, n), groupsLeft: Math.max(0, first.length - n) };
}

/**
 * Pure: the text elements whose look changed between rest and the state (color, opacity,
 * shadow, size, weight, or a background, filter or blend mode behind them). Only those are
 * measured: text that looks as at rest has the resting contrast, which the default-state rules
 * judge.
 */
export function changedTexts(rest: StateTextStyle, now: StateTextStyle): number[] {
  const out: number[] = [];
  now.texts.forEach((t, i) => {
    const before = rest.texts[i];
    if (before && before.look !== t.look) out.push(i);
  });
  return out;
}

/** Pure: until when the check may start measuring another control. */
export function stateBudgetUntil(start: number, timeLeftMs: number): number {
  return start + Math.max(0, Math.min(STATE_MAX_MS, timeLeftMs * STATE_SHARE));
}

/** One text element measured in a state. */
interface StateResult {
  state: InteractionState;
  index: number;
  glyphs: GlyphContrast | undefined;
  backgrounds: Rgba[];
  fg: Rgba;
  color: string;
  opacity: number;
  threshold: number;
  /** A crop taken while the state was shown, when the text failed in it. */
  png?: Uint8Array;
}

/** The same text at rest. */
interface RestResult {
  glyphs: GlyphContrast | undefined;
  color: string;
  threshold: number;
}

const styleOf = (page: Page, c: StateTextCandidate): Promise<StateTextStyle | undefined> =>
  page.evaluate(({ id, texts }) => window.__ca11yVisual.stateTextStyle(id, texts), {
    id: c.id,
    texts: c.texts,
  });

const inState = (state: InteractionState, s: StateTextStyle | undefined): boolean =>
  !!s && (state === 'hover' ? s.hovered : s.focusVisible && !s.hovered);

/**
 * Two shots of the text's box as it is on screen now, without scrolling: shown, and with only its
 * glyphs transparent. The difference is the glyph mask; the second shot the background under each
 * glyph pixel, which the known color (with opacity) is composited over.
 */
async function glyphsNow(
  page: Page,
  id: number,
  box: Box | undefined,
  fg: Rgba,
  opacity: number,
): Promise<{ glyphs: GlyphContrast | undefined; backgrounds: Rgba[]; clip?: Box }> {
  const viewport = await page.evaluate(() => window.__ca11yVisual.viewportSize());
  const clip = box && clampClip(box, 2, viewport);
  if (!clip) return { glyphs: undefined, backgrounds: [] };
  const shown = await viewportShot(page, clip);
  const hidden = await hiddenShot(page, id, undefined, clip);
  if (shown.width !== hidden.width || shown.height !== hidden.height)
    return { glyphs: undefined, backgrounds: [] };
  const mask = diffMask(shown, hidden);
  return {
    glyphs: glyphContrast(mask, hidden, fg, opacity),
    backgrounds: glyphBackgrounds(mask, hidden),
    clip,
  };
}

/**
 * Measures the text elements whose look the state changed, while the state is shown. A result
 * counts only when the control is still in the state, and the text looks the same, after the
 * shots.
 */
async function measureState(
  run: VisualRun,
  c: StateTextCandidate,
  state: InteractionState,
  rest: StateTextStyle,
  now: StateTextStyle,
): Promise<StateResult[]> {
  const { page } = run.ctx;
  const out: StateResult[] = [];
  for (const index of changedTexts(rest, now)) {
    const t = now.texts[index];
    const id = c.texts[index];
    if (!t || id === undefined) continue;
    const fg = parseCssColor(t.color);
    if (!fg || fg.a === 0 || t.opacity <= 0) continue;
    const box = await page.evaluate((i) => window.__ca11yVisual.ownTextBoxNow(i), id);
    const m = await glyphsNow(page, id, box, fg, t.opacity);
    const after = await styleOf(page, c);
    if (!inState(state, after) || after?.texts[index]?.look !== t.look) continue;
    const threshold = textContrastThreshold(t.fontSize, t.fontWeight);
    const fails = detectContrastOverBackground(m.glyphs, threshold);
    // The crop is taken now, while the state is shown; the finding is emitted later.
    const crop = fails && box && run.canSaveShot() ? await run.grabViewportArea(box) : undefined;
    out.push({
      state,
      index,
      glyphs: m.glyphs,
      backgrounds: m.backgrounds,
      fg,
      color: t.color,
      opacity: t.opacity,
      threshold,
      ...(crop ? { png: crop.png } : {}),
    });
  }
  return out;
}

/** Moves the pointer out of the way and takes focus away. */
async function toRest(page: Page): Promise<void> {
  await page.mouse.move(POINTER_PARK.x, POINTER_PARK.y);
  await page.evaluate(() => window.__ca11yVisual.blur());
}

/**
 * Hover: the pointer moves onto a point where the control itself is hit. Focus: Escape first, so
 * the browser treats the focus given by script as keyboard focus (`:focus-visible` rules apply),
 * then focus. Each state is measured only when the control really is in it, and only for text
 * whose look the state changed. Text that fails in a state is measured at rest too, with the
 * pointer away and no focus.
 */
async function measureControl(run: VisualRun, c: StateTextCandidate): Promise<void> {
  const { page } = run.ctx;
  await toRest(page);
  // Scrolls the control into view (the shots are taken from the screen).
  const point = await page.evaluate((id) => window.__ca11yVisual.hoverPoint(id), c.id);
  await settle(page, SETTLE_MS);
  const rest = await styleOf(page, c);
  if (!rest || rest.hovered || rest.focusVisible) return;
  const results: StateResult[] = [];
  if (point) {
    await page.mouse.move(point.x, point.y);
    await settle(page, SETTLE_MS);
    const now = await styleOf(page, c);
    if (now && inState('hover', now))
      results.push(...(await measureState(run, c, 'hover', rest, now)));
    await page.mouse.move(POINTER_PARK.x, POINTER_PARK.y);
  }
  await page.keyboard.press('Escape');
  await page.evaluate((id) => window.__ca11yVisual.focus(id), c.id);
  await settle(page, SETTLE_MS);
  const focused = await styleOf(page, c);
  if (focused && inState('focus', focused))
    results.push(...(await measureState(run, c, 'focus', rest, focused)));
  await toRest(page);
  const failing = results.filter((r) => detectContrastOverBackground(r.glyphs, r.threshold));
  if (!failing.length) return;
  await settle(page, SETTLE_MS);
  const restNow = await styleOf(page, c);
  if (!restNow || restNow.hovered || restNow.focusVisible) return;
  const restBy = new Map<number, RestResult>();
  for (const index of new Set(failing.map((r) => r.index))) {
    const t = restNow.texts[index];
    const id = c.texts[index];
    if (!t || id === undefined) continue;
    const fg = parseCssColor(t.color);
    const threshold = textContrastThreshold(t.fontSize, t.fontWeight);
    if (!fg || fg.a === 0 || t.opacity <= 0) {
      restBy.set(index, { glyphs: undefined, color: t.color, threshold });
      continue;
    }
    // Scrolling is fine at rest: nothing is hovered.
    const box = await page.evaluate((i) => window.__ca11yVisual.textViewportBox(i), id);
    const m = await glyphsNow(page, id, box, fg, t.opacity);
    restBy.set(index, { glyphs: m.glyphs, color: t.color, threshold });
  }
  await report(run, c, failing, restBy);
}

const stateWords = (state: InteractionState) =>
  state === 'hover' ? 'hovered' : 'focused from the keyboard';
const stateSelector = (state: InteractionState) =>
  state === 'hover' ? '`:hover`' : '`:focus` / `:focus-visible`';

const measurement = (m: GlyphContrast) => ({
  median: round(m.median),
  p10: round(m.p10),
  worst: round(m.worst),
  glyphPixels: m.samples,
});

/** Emits one finding for the control, naming each state its text fails in. */
async function report(
  run: VisualRun,
  c: StateTextCandidate,
  failing: StateResult[],
  restBy: Map<number, RestResult>,
): Promise<void> {
  const reported: { r: StateResult; tier: Tier; rest?: RestResult }[] = [];
  for (const r of failing) {
    const rest = restBy.get(r.index);
    const tier = detectHoverFocusTextContrast({
      state: r.glyphs,
      threshold: r.threshold,
      rest: rest?.glyphs,
      restThreshold: rest?.threshold ?? r.threshold,
    });
    if (tier && r.glyphs) reported.push({ r, tier, ...(rest ? { rest } : {}) });
  }
  const tier = controlTier(reported.map(({ r, tier }) => ({ state: r.state, tier })));
  if (!tier) return;
  // The finding leads with the most severe state, then the lowest median.
  reported.sort((a, b) => {
    const order = (t: Tier) => (t === 'violation' ? 0 : t === 'likely' ? 1 : 2);
    return order(a.tier) - order(b.tier) || (a.r.glyphs?.median ?? 0) - (b.r.glyphs?.median ?? 0);
  });
  const lead = reported[0];
  if (!lead?.r.glyphs) return;
  const what = c.kind === 'control' ? 'control' : c.kind;
  const states = [...new Set(reported.map(({ r }) => r.state))];
  const sentences = reported.map(({ r, tier: t, rest }) => {
    const g = r.glyphs as GlyphContrast;
    const atRest = rest?.glyphs ? ` (${round(rest.glyphs.median)}:1 at rest)` : '';
    return t === 'violation'
      ? `When it is ${stateWords(r.state)}, its text has a median contrast of ${round(g.median)}:1 against the real pixels behind it${atRest}, under the ${r.threshold}:1 it needs.`
      : `When it is ${stateWords(r.state)}, part of its text drops to ${round(g.p10)}:1 against the real pixels behind it (needs ${r.threshold}:1), although the median is ${round(g.median)}:1${atRest}.`;
  });
  const message = `The ${what} "${c.name}" is harder to read in ${states.length > 1 ? 'its hover and focus states' : `its ${states[0]} state`} than at rest. ${sentences.join(' ')} People with low vision lose its text just as they point at it or move to it.`;
  const suggestion = suggestionFor(
    { opacity: lead.r.opacity },
    { fg: lead.r.fg, backgrounds: lead.r.backgrounds },
    lead.r.threshold,
  );
  const screenshot = await run.saveShot(
    `${hoverFocusTextContrastRule.id.replace('/', '-')}-${lead.r.state}`,
    lead.r.png,
  );
  const perState = Object.fromEntries(
    reported.map(({ r, rest }) => [
      r.state,
      {
        ...measurement(r.glyphs as GlyphContrast),
        threshold: r.threshold,
        color: r.color,
        ...(rest?.glyphs ? { restMedian: round(rest.glyphs.median) } : {}),
      },
    ]),
  );
  await run.emit(hoverFocusTextContrastRule, {
    selector: c.selector,
    tier,
    message,
    evidence: {
      ...(screenshot ? { screenshot } : {}),
      data: {
        method: 'real-pixel',
        state: lead.r.state,
        states,
        ...measurement(lead.r.glyphs),
        threshold: lead.r.threshold,
        color: lead.r.color,
        ...(lead.rest ? { restColor: lead.rest.color } : {}),
        ...(lead.rest?.glyphs ? { restMedian: round(lead.rest.glyphs.median) } : {}),
        control: c.kind,
        ...perState,
        ...(suggestion ? { suggestedColor: suggestion.hex, suggestedRatio: suggestion.ratio } : {}),
      },
    },
    fix: `In the ${stateSelector(lead.r.state)} style: ${contrastFix({
      threshold: lead.r.threshold,
      ...(suggestion ? { suggestion } : {}),
    })}`,
  });
}

/**
 * SC 1.4.3 for the text of links, buttons and other controls in their hover and focus states
 * (#188 item 3). Rules scanners read the resting colors only; a `:hover` or `:focus` style that
 * changes the text color or its background is measured here, with real pixels, while the state is
 * shown. Runs once per page (its own state): moving the pointer would close what another state
 * opened by hover. CSS transitions are switched off meanwhile, so each style is read at its end
 * value; the pointer, focus and scroll positions are put back afterwards.
 */
export async function checkHoverFocusTextContrast(run: VisualRun): Promise<void> {
  const max = run.config.maxHoverFocusContrast;
  if (max <= 0 || run.ctx.state !== 'default') return;
  const { page } = run.ctx;
  const found = await page.evaluate((n) => window.__ca11yVisual.stateTextCandidates(n), SCAN_LIMIT);
  if (!found.candidates.length) return;
  const plan = planStateTriggers(found.candidates, max);
  const until = stateBudgetUntil(Date.now(), run.timeLeft());
  let measured = 0;
  await page.evaluate(() => window.__ca11yVisual.setTransitionsOff(true));
  try {
    await withScrollRestored(page, async () => {
      for (const c of plan.order) {
        if (Date.now() >= until || run.outOfTime(3_000)) break;
        measured++;
        await measureControl(run, c);
      }
    });
  } finally {
    await toRest(page).catch(() => undefined);
    await page.evaluate(() => window.__ca11yVisual.setTransitionsOff(false)).catch(() => undefined);
    // Style groups left unmeasured (the cap, or the check's time ran out) are a gap, not a pass.
    const distinct = new Set(plan.order.slice(0, measured).map((c) => c.styleKey)).size;
    const groups = new Set(found.candidates.map((c) => c.styleKey)).size;
    if (found.truncated || distinct < groups)
      run.ctx.reportIncomplete?.('cap', { ruleId: hoverFocusTextContrastRule.id });
  }
}
