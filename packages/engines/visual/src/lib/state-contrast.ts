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
  isVerifiedPass,
  suggestionFor,
  viewportShot,
  withScrollRestored,
} from './contrast.js';
import { contrastFix } from './contrast-fix.js';
import type { Box } from './geometry.js';
import { openStateForcer, type StateForcer } from './forced-state.js';
import { hoverPointOf, settle } from './hover.js';
import { markHoverListeners } from './hover-listeners.js';
import { diffMask, glyphBackgrounds, glyphContrast, type GlyphContrast } from './pixels.js';
import type { StateTextCandidate, StateTextStyle } from './probe.js';

/** Controls the probe looks at per page view, before planning (one page evaluation). */
const SCAN_LIMIT = 300;
/** Share of the time left when the check starts that it may use, and its ceiling in ms. */
export const STATE_SHARE = 0.2;
export const STATE_MAX_MS = 15_000;
/**
 * The least time the check gets (#188), so a slow runner that spent the engine's time on earlier
 * checks doesn't leave it too little to finish a page with a dozen hover and focus looks. It never
 * takes more than `STATE_FLOOR_SHARE` of the time left, so the checks after it keep the rest.
 */
export const STATE_MIN_MS = 5_000;
export const STATE_FLOOR_SHARE = 0.4;
/** Longest wait for a hover or focus style to paint (transitions are switched off meanwhile). */
const SETTLE_MS = 300;
/** Where the pointer waits while the resting and focused looks are read. */
const POINTER_PARK = { x: 1, y: 1 };

/**
 * Controls styled alike at rest: the same `styleKey` (tag, classes, role, text colors and
 * backgrounds). Controls with a hover or focus listener of their own form groups apart from the
 * others: script may change their look where CSS alone does not.
 */
export interface StateGroup {
  key: string;
  /** The first control of the group in page order: the one checked and measured. */
  first: StateTextCandidate;
  /** How many controls share the look. */
  size: number;
}

/** Pure: the style groups, in the page order of their first control. */
export function planStateGroups(candidates: readonly StateTextCandidate[]): StateGroup[] {
  const groups = new Map<string, StateGroup>();
  for (const c of candidates) {
    const key = c.listened ? `${c.styleKey}|listener` : c.styleKey;
    const g = groups.get(key);
    if (g) g.size++;
    else groups.set(key, { key, first: c, size: 1 });
  }
  return [...groups.values()];
}

/**
 * What the forced-state pre-pass found for a group: its text looks as at rest with `:hover` and
 * with `:focus` / `:focus-visible` forced (`same`), it looks different in one of them (`changed`),
 * or the pre-pass couldn't tell (`unknown`: no DevTools protocol, the control was gone, or the
 * pointer was already on it). Groups not reached before the time ran out have no entry.
 */
export type PrepassVerdict = 'same' | 'changed' | 'unknown';

/**
 * Pure: what measuring a control's text in a state stands for, read from the look at rest and in
 * the state. Undefined when no text's look changed (nothing to measure in that state). When every
 * changed text sits on a background CSS alone decides (`solid`), at full opacity, the key is
 * those texts' colors, thresholds and backgrounds: real pixels give every glyph pixel the same
 * ratio there, so any control, in either state, with the same key measures the same, whatever its
 * class or position. Otherwise the key is the group's own (`own|<group>|<looks>`): it only lets
 * the focus state of the control stand on a hover state that looked exactly the same.
 */
export function stateMeasureKey(
  groupKey: string,
  rest: StateTextStyle,
  now: StateTextStyle,
): string | undefined {
  const changed = changedTexts(rest, now);
  if (!changed.length) return undefined;
  const parts: string[] = [];
  for (const i of changed) {
    const t = now.texts[i];
    if (!t?.solid || t.opacity !== 1) {
      return `own|${groupKey}|${changed.map((j) => now.texts[j]?.look ?? '').join('||')}`;
    }
    parts.push(`${t.color}|${textContrastThreshold(t.fontSize, t.fontWeight)}|${t.solid}`);
  }
  return `solid|${[...new Set(parts)].sort().join('||')}`;
}

/** The states a group's look changes in, with what measuring each stands for (`stateMeasureKey`). */
export type StateKeys = Partial<Record<InteractionState, string>>;

/** What the forced-state pre-pass found for a group: its verdict and, when it could tell, its keys. */
export interface PrepassResult {
  verdict: PrepassVerdict;
  keys?: StateKeys;
}

/**
 * Pure: the states of a group to measure for real, given the keys already measured with a pass
 * (`passed`). A state whose key passed is covered: the same look was measured elsewhere on the
 * page and passed. Without keys (a listener of its own, or the pre-pass couldn't tell) both states
 * are measured. Hover comes first.
 */
export function statesToMeasure(
  keys: StateKeys | undefined,
  passed: ReadonlySet<string>,
): InteractionState[] {
  if (!keys) return ['hover', 'focus'];
  return (['hover', 'focus'] as const).filter((s) => {
    const k = keys[s];
    return k !== undefined && !passed.has(k);
  });
}

/**
 * Pure: whether a state's measurement counts as a pass that other controls with its key can
 * stand on: every changed text (`changed`) was measured whole, with enough glyph pixels
 * (`verified`, as `isVerifiedPass`), and none is under its threshold, even in its worst 10% of
 * glyph pixels. A failing or incomplete state stands for nothing: controls that share its key are
 * measured on their own, so each keeps its own finding.
 */
export function statePassed(
  changed: number,
  results: readonly { glyphs: GlyphContrast | undefined; threshold: number; verified: boolean }[],
): boolean {
  return (
    changed > 0 &&
    results.length === changed &&
    results.every(
      (r) => r.verified && !!r.glyphs && !detectContrastOverBackground(r.glyphs, r.threshold),
    )
  );
}

/**
 * Pure: the groups to measure for real, in page order. A group whose look the forced states left
 * unchanged is covered: its text shows with its resting contrast, which the default-state rules
 * judge. Groups with a listener are always measured: script may change what forcing CSS states
 * doesn't show. `unchecked`: groups the pre-pass didn't reach, whose look is unknown.
 */
export function groupsToMeasure(
  groups: readonly StateGroup[],
  verdicts: ReadonlyMap<string, PrepassResult>,
): { measure: StateGroup[]; unchecked: number } {
  const measure: StateGroup[] = [];
  let unchecked = 0;
  for (const g of groups) {
    if (g.first.listened) {
      measure.push(g);
      continue;
    }
    const v = verdicts.get(g.key)?.verdict;
    if (v === undefined) unchecked++;
    else if (v !== 'same') measure.push(g);
  }
  return { measure, unchecked };
}

/**
 * Pure: the order to measure groups in (#188), so the time share goes furthest: first the groups
 * with a state whose key (`keysOf`) the most groups share, since a pass on that key covers them
 * all; then the groups with fewer states to show (one state costs about half of two); then page
 * order. Groups without keys (a listener of their own, or the pre-pass couldn't tell) share
 * nothing and show both states, so they come last. Order changes no result when every group is
 * measured: a key that fails stands for nothing, so each control that shares it is still
 * measured and keeps its own finding.
 */
export function orderGroupsToMeasure(
  groups: readonly StateGroup[],
  keysOf: (g: StateGroup) => StateKeys | undefined,
): StateGroup[] {
  const keyList = (g: StateGroup): string[] | undefined => {
    const keys = keysOf(g);
    if (!keys) return undefined;
    return [...new Set([keys.hover, keys.focus])].filter((k): k is string => k !== undefined);
  };
  const holders = new Map<string, number>();
  for (const g of groups) {
    for (const k of keyList(g) ?? []) holders.set(k, (holders.get(k) ?? 0) + 1);
  }
  return groups
    .map((g, index) => {
      const keys = keyList(g);
      const states = keysOf(g);
      return {
        g,
        index,
        shared: keys ? Math.max(0, ...keys.map((k) => holders.get(k) ?? 0)) : 0,
        cost: states ? (['hover', 'focus'] as const).filter((s) => states[s]).length : 2,
      };
    })
    .sort((a, b) => b.shared - a.shared || a.cost - b.cost || a.index - b.index)
    .map((r) => r.g);
}

/** Parts of the error messages Playwright and the DevTools protocol give when the page goes away. */
const NAVIGATION_MESSAGES = [
  'execution context was destroyed',
  'cannot find context with specified id',
  'frame was detached',
  'target navigated or closed',
  'target closed',
  'has been closed',
];

/**
 * Pure: whether an error thrown while measuring a control means the page itself went away: a
 * focus or hover handler loaded another page (keyboard/context-change-on-focus-navigation.html),
 * so the page's script context was destroyed, its frame detached, or the page closed. Matched on
 * plain substrings of the message (no regular expression over page-controlled text).
 */
export function isNavigationError(err: unknown): boolean {
  const message = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return NAVIGATION_MESSAGES.some((m) => message.includes(m));
}

/**
 * Pure: whether the group at `index` (0-based, among the groups to measure) may be measured: at
 * most `max` (`visual.maxHoverFocusContrast`) groups, and only inside the check's share of the
 * time (`now < until`).
 */
export function mayMeasureGroup(index: number, max: number, now: number, until: number): boolean {
  return index < max && now < until;
}

/**
 * Pure: whether the page view is incomplete for the rule (ADR 0026 `cap`): more controls than the
 * probe looks at, groups the pre-pass didn't reach, or groups whose look changes (or may change)
 * left unmeasured by the cap or the time. Groups that look as at rest are covered, not a gap, and
 * so are groups whose states all share a key that passed elsewhere: `done` counts the groups
 * measured and the groups covered that way.
 */
export function stateCapGap(r: {
  truncated: boolean;
  unchecked: number;
  toMeasure: number;
  done: number;
}): boolean {
  return r.truncated || r.unchecked > 0 || r.done < r.toMeasure;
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

/**
 * Walks the groups to measure in the order given (`orderGroupsToMeasure`). A group whose states
 * all have a key that passed is covered; otherwise it is measured while `mayStart` allows (given
 * how many groups were measured), and after that only covered groups are counted. `progress.done`
 * counts covered groups and every group whose measurement started, as soon as it starts, and the
 * count survives a throw for the gap check in the caller's `finally`.
 *
 * A measurement that throws is handled by why it threw (`leftPage`):
 * - The page went away (a focus handler that loads another page, so the next page evaluation
 *   throws): the group stays counted and the error ends the walk, as before. The control was
 *   measured as far as the page let it be, and nothing is left on this page view to measure; a
 *   `cap` gap here would only say the page navigated, which the keyboard and states engines
 *   report under 3.2.1 (keyboard/context-change-on-focus-navigation.html stays a full scan).
 * - Any other reason (a screenshot or a page evaluation that failed on a page still there): the
 *   group is uncounted, so its look is reported as unmeasured (a `cap` gap, not a pass), and the
 *   walk goes on to the next group.
 */
export async function walkStateGroups(
  groups: readonly StateGroup[],
  progress: { done: number },
  io: {
    keysOf: (g: StateGroup) => StateKeys | undefined;
    mayStart: (measured: number) => boolean;
    measure: (
      g: StateGroup,
      states: InteractionState[],
      keys: StateKeys | undefined,
      passed: Set<string>,
    ) => Promise<void>;
    /** Whether the error means the page went away (`isNavigationError`, or the page changed). */
    leftPage: (err: unknown) => boolean | Promise<boolean>;
    /** Told about a measurement that failed on a page still there (for a debug log). */
    onFailed?: (g: StateGroup, err: unknown) => void;
  },
): Promise<void> {
  // Keys of states measured with a pass: a group whose states all have one is covered.
  const passed = new Set<string>();
  let measured = 0;
  let stopped = false;
  for (const g of groups) {
    const keys = io.keysOf(g);
    const states = statesToMeasure(keys, passed);
    if (!states.length) {
      progress.done++;
      continue;
    }
    if (stopped) continue;
    if (!io.mayStart(measured)) {
      // Later groups may still be covered by a key that passed.
      stopped = true;
      continue;
    }
    measured++;
    progress.done++;
    try {
      await io.measure(g, states, keys, passed);
    } catch (err) {
      if (await io.leftPage(err)) throw err;
      progress.done--;
      io.onFailed?.(g, err);
    }
  }
}

/**
 * Pure: until when the check may start measuring another control: `STATE_SHARE` of the time left,
 * at least `STATE_MIN_MS` but never more than `STATE_FLOOR_SHARE` of the time left for that floor,
 * and at most `STATE_MAX_MS`.
 */
export function stateBudgetUntil(start: number, timeLeftMs: number): number {
  const floor = Math.min(STATE_MIN_MS, timeLeftMs * STATE_FLOOR_SHARE);
  return start + Math.max(0, Math.min(STATE_MAX_MS, Math.max(timeLeftMs * STATE_SHARE, floor)));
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
  /** The whole text was captured, with enough glyph pixels for a pass to count (`isVerifiedPass`). */
  verified: boolean;
  /** A crop taken while the state was shown, when the text failed in it. */
  png?: Uint8Array;
}

/** The same text at rest. */
interface RestResult {
  glyphs: GlyphContrast | undefined;
  color: string;
  threshold: number;
}

const styleOf = (
  page: Page,
  c: StateTextCandidate,
  solid = false,
): Promise<StateTextStyle | undefined> =>
  page.evaluate(({ id, texts, solid }) => window.__ca11yVisual.stateTextStyle(id, texts, solid), {
    id: c.id,
    texts: c.texts,
    solid,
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
      verified: !!box && !!m.clip && isVerifiedPass(m.glyphs, m.clip, box),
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
 * then focus. Only the `states` asked for are shown, and a state whose key (`keys`) passed by the
 * time it comes up (the hover state just before looked the same) is skipped. Each state is
 * measured only when the control really is in it, and only for text whose look the state changed;
 * a state that passes adds the key of its real look to `passed`. Text that fails in a state is
 * measured at rest too, with the pointer away and no focus.
 */
async function measureControl(
  run: VisualRun,
  g: StateGroup,
  states: readonly InteractionState[],
  keys: StateKeys | undefined,
  passed: Set<string>,
): Promise<void> {
  const c = g.first;
  const { page } = run.ctx;
  await toRest(page);
  // Scrolls the control into view (the shots are taken from the screen).
  const point = await hoverPointOf(page, c.id);
  await settle(page, SETTLE_MS);
  const rest = await styleOf(page, c);
  if (!rest || rest.hovered || rest.focusVisible) return;
  const results: StateResult[] = [];
  const skip = (state: InteractionState) => {
    const k = keys?.[state];
    return !states.includes(state) || (k !== undefined && passed.has(k));
  };
  const measureNow = async (state: InteractionState, now: StateTextStyle | undefined) => {
    if (!now || !inState(state, now)) return;
    const measured = await measureState(run, c, state, rest, now);
    results.push(...measured);
    const key = stateMeasureKey(g.key, rest, now);
    if (key && statePassed(changedTexts(rest, now).length, measured)) passed.add(key);
  };
  if (point && !skip('hover')) {
    await page.mouse.move(point.x, point.y);
    await settle(page, SETTLE_MS);
    await measureNow('hover', await styleOf(page, c, true));
    await page.mouse.move(POINTER_PARK.x, POINTER_PARK.y);
  }
  if (!skip('focus')) {
    await page.keyboard.press('Escape');
    await page.evaluate((id) => window.__ca11yVisual.focus(id), c.id);
    await settle(page, SETTLE_MS);
    await measureNow('focus', await styleOf(page, c, true));
  }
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
 * The cheap pre-pass for one control (#188): with `:hover`, then `:focus` and `:focus-visible`
 * forced in CSS (DevTools `CSS.forcePseudoState`), reads its text's look. No pointer move, no
 * wait, no screenshot. Transitions are off, so each read is the state's end value.
 */
async function prepass(page: Page, forcer: StateForcer, g: StateGroup): Promise<PrepassResult> {
  const c = g.first;
  // On screen, so what is drawn around the text can be read (`solid`).
  await page.evaluate((id) => window.__ca11yVisual.hoverRects(id), c.id);
  const rest = await styleOf(page, c);
  // Already hovered or focused at rest: the real measurement decides (it skips such a control).
  if (!rest || rest.hovered || rest.focusVisible) return { verdict: 'unknown' };
  const chain = await forcer.resolve(c.id, c.texts);
  if (!chain) return { verdict: 'unknown' };
  try {
    const keys: StateKeys = {};
    for (const state of ['hover', 'focus'] as const) {
      await forcer.force(chain, state);
      const now = await styleOf(page, c, true);
      if (!now) return { verdict: 'unknown' };
      const key = stateMeasureKey(g.key, rest, now);
      if (key) keys[state] = key;
    }
    return keys.hover || keys.focus ? { verdict: 'changed', keys } : { verdict: 'same' };
  } catch {
    return { verdict: 'unknown' };
  } finally {
    await forcer.clear();
  }
}

/**
 * Runs the pre-pass on the first control of each group without a listener, while the check's
 * time allows. Without the DevTools protocol every group is `unknown` (measured for real).
 */
async function prepassGroups(
  run: VisualRun,
  groups: readonly StateGroup[],
  until: number,
): Promise<Map<string, PrepassResult>> {
  const verdicts = new Map<string, PrepassResult>();
  const todo = groups.filter((g) => !g.first.listened);
  if (!todo.length) return verdicts;
  const { page } = run.ctx;
  const forcer = await openStateForcer(page);
  if (!forcer) {
    for (const g of todo) verdicts.set(g.key, { verdict: 'unknown' });
    return verdicts;
  }
  try {
    for (const g of todo) {
      if (Date.now() >= until || run.outOfTime(3_000)) break;
      verdicts.set(g.key, await prepass(page, forcer, g));
    }
  } finally {
    await forcer.close();
  }
  return verdicts;
}

/** The address without its fragment: moving to an anchor keeps the same page. */
const withoutHash = (url: string): string => url.split('#', 1)[0] ?? url;

/**
 * Whether the page is no longer the one the check started on: another address, or the same
 * address loaded again (the probe is gone). A page that can't be read counts as changed.
 */
async function pageChanged(page: Page, url: string): Promise<boolean> {
  if (withoutHash(page.url()) !== withoutHash(url)) return true;
  return page
    .evaluate(() => !Object.prototype.hasOwnProperty.call(window, '__ca11yVisual'))
    .catch(() => true);
}

/**
 * SC 1.4.3 for the text of links, buttons and other controls in their hover and focus states
 * (#188 item 3). Rules scanners read the resting colors only; a `:hover` or `:focus` style that
 * changes the text color or its background is measured here, with real pixels, while the state is
 * shown. Runs once per page (its own state): moving the pointer would close what another state
 * opened by hover. CSS transitions are switched off meanwhile, so each style is read at its end
 * value; the pointer, focus and scroll positions are put back afterwards.
 *
 * A pre-pass forces each style group's states in CSS first and reads the look only; just the
 * groups whose look changes, and controls with their own hover or focus listeners, are measured
 * for real, up to `visual.maxHoverFocusContrast` groups within a share of the time left. A state
 * whose look was already measured with a pass (the same text color and threshold on the same
 * solid background, `stateMeasureKey`) isn't measured again, and a group with nothing left to
 * measure is covered. A look that fails stands for nothing: each control that shares it is
 * measured, so each keeps its own finding. The groups whose looks the most groups share, and the
 * cheapest ones, are measured first (`orderGroupsToMeasure`), and the check gets at least
 * `STATE_MIN_MS` when the engine has the time (`stateBudgetUntil`).
 */
export async function checkHoverFocusTextContrast(run: VisualRun): Promise<void> {
  const max = run.config.maxHoverFocusContrast;
  if (max <= 0 || run.ctx.state !== 'default') return;
  const { page } = run.ctx;
  // Script-only hover and focus styles: their controls are measured for real (best effort).
  const listeners = await markHoverListeners(page, SCAN_LIMIT).catch(() => ({
    marked: 0,
    failed: true,
  }));
  if (listeners.failed) run.ctx.log.debug('engine-visual: hover listener read failed');
  const found = await page.evaluate((n) => window.__ca11yVisual.stateTextCandidates(n), SCAN_LIMIT);
  if (!found.candidates.length) return;
  const groups = planStateGroups(found.candidates);
  const until = stateBudgetUntil(Date.now(), run.timeLeft());
  const url = page.url();
  let toMeasure = 0;
  let unchecked = groups.length;
  const progress = { done: 0 };
  await page.evaluate(() => window.__ca11yVisual.setTransitionsOff(true));
  try {
    await toRest(page);
    await settle(page, SETTLE_MS);
    await withScrollRestored(page, async () => {
      const verdicts = await prepassGroups(run, groups, until);
      const plan = groupsToMeasure(groups, verdicts);
      toMeasure = plan.measure.length;
      unchecked = plan.unchecked;
      const keysOf = (g: StateGroup) => (g.first.listened ? undefined : verdicts.get(g.key)?.keys);
      await walkStateGroups(orderGroupsToMeasure(plan.measure, keysOf), progress, {
        keysOf,
        mayStart: (measured) =>
          mayMeasureGroup(measured, max, Date.now(), until) && !run.outOfTime(3_000),
        measure: (g, states, keys, passed) => measureControl(run, g, states, keys, passed),
        leftPage: async (err) => isNavigationError(err) || (await pageChanged(page, url)),
        onFailed: (g, err) =>
          run.ctx.log.debug('engine-visual: hover/focus measurement failed', {
            selector: g.first.selector,
            error: String(err),
          }),
      });
    });
  } finally {
    await toRest(page).catch(() => undefined);
    await page.evaluate(() => window.__ca11yVisual.setTransitionsOff(false)).catch(() => undefined);
    // Groups whose look changes left unmeasured (the cap, or the check's time ran out) are a gap,
    // not a pass. Groups that look as at rest are covered.
    if (stateCapGap({ truncated: found.truncated, unchecked, toMeasure, done: progress.done }))
      run.ctx.reportIncomplete?.('cap', { ruleId: hoverFocusTextContrastRule.id });
  }
}
