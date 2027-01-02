import {
  deadlineIn,
  isOwnPageState,
  pastDeadline,
  timeLeftMs,
  type Engine,
  type PageContext,
} from '@clear-a11y/browser';
import {
  createFinding,
  isSafeToActivateOnFlow,
  type ClearA11yConfig,
  type Finding,
  type FocusStop,
  type RuleMeta,
} from '@clear-a11y/core';
import { ENGINE_NAME as KEYBOARD_ENGINE, type WalkEnd } from '@clear-a11y/engine-keyboard';
import { ENGINE_NAME as VISUAL_ENGINE } from '@clear-a11y/engine-visual';
import { z } from 'zod';
import type { CrossEngineStep } from './hover-links.js';
import { RUNNER_ENGINE } from './page-titles.js';

/**
 * Functions lost when the page is zoomed (#197 lead 2, #198 lead 3). engine-keyboard walks the Tab
 * order at the scan viewport and engine-visual changes the layout; engines never import each
 * other, so the runner joins them: it walks the Tab order with engine-keyboard's walker at the
 * scan viewport, again at 320 CSS px wide (1.4.10 Reflow) and again with the browser's default
 * text size doubled (1.4.4 Resize Text), and reports controls Tab reached at the scan viewport
 * that it no longer reaches, or reaches only off screen, clipped, invisible or covered.
 *
 * Before it reports a control, it looks for the same control in the new layout: a stop with the
 * same accessible name anywhere in the new walk counts as the control, and up to
 * `MAX_TOGGLES` new menu buttons or disclosures are opened from the keyboard to see whether they
 * show it. A control found that way is not reported. One that isn't is `likely`; when new
 * controls appeared that may lead to it but don't show it, or when it is only covered, a person
 * decides (`needs-review`).
 *
 * The findings name the runner as their engine; the rule ids stay under `keyboard/`, because the
 * check is a Tab walk.
 */

/** 320 CSS px wide and 256 tall: 400% zoom of a 1280 × 1024 window, the size 1.4.10 names. */
export const REFLOW_LAYOUT = { width: 320, height: 256 } as const;
/** How much the browser's default text size is multiplied (1.4.4: up to 200%). */
export const TEXT_SIZE_FACTOR = 2;
/** Most Tab presses in each walk by default (`keyboard.zoomWalkMaxStops`). */
export const DEFAULT_ZOOM_WALK_MAX_STOPS = 60;
/** Longest the step may take on one page, in ms, whatever `timeoutMs` is. */
export const ZOOM_WALK_MAX_MS = 40_000;
/** New menu buttons and disclosures opened per layout to look for lost controls. */
export const MAX_TOGGLES = 3;
/** Findings per rule per page view; the rest are counted in the evidence. */
export const MAX_LOSS_FINDINGS = 5;
/** Stops of the new walk kept in a finding's focus path. */
const FOCUS_PATH_STOPS = 30;
/** Names of new controls listed in a message or question. */
const LISTED_NAMES = 3;

export type ZoomMode = 'reflow' | 'text-size';

export const reflowTabStopLostRule: RuleMeta = {
  id: 'keyboard/reflow-tab-stop-lost',
  engine: RUNNER_ENGINE,
  wcag: ['1.4.10'],
  tier: 'likely',
  title: 'Control the keyboard reaches at full width is lost at 320 CSS px',
  description:
    'Tab reaches this link, button or field at the scan viewport, but at 320 CSS px wide (400% zoom) Tab no longer reaches it, or focus lands on it off screen, clipped, invisible or covered, and no control that appears at that width leads to it. People who zoom in and use a keyboard lose that function.',
  fix: 'Keep every control in the Tab order and on screen at 320 CSS px: let rows wrap, and move controls that no longer fit behind a menu or disclosure button that opens with Enter and Space. Don\'t set `tabindex="-1"`, `display: none` or `visibility: hidden` on controls at small widths unless something else at that width leads to them.',
};

export const textResizeTabStopLostRule: RuleMeta = {
  id: 'keyboard/text-resize-tab-stop-lost',
  engine: RUNNER_ENGINE,
  wcag: ['1.4.4'],
  tier: 'likely',
  title: 'Control the keyboard reaches is lost when text is enlarged to 200%',
  description:
    "Tab reaches this link, button or field at the page's own text size, but with the browser's default text size doubled Tab no longer reaches it, or focus lands on it off screen, clipped, invisible or covered, and no control that appears at that size leads to it. People who enlarge text and use a keyboard lose that function.",
  fix: 'Let containers grow with their text (no fixed heights with `overflow: hidden` around controls), and when controls no longer fit, move them behind a menu or disclosure button instead of hiding them. Scripts that hide items that don\'t fit ("priority+" navigation) must add a "More" button that leads to them.',
};

/** Rules this module reports (registered through `allRules()`). */
export const tabWalkZoomRules: readonly RuleMeta[] = [
  reflowTabStopLostRule,
  textResizeTabStopLostRule,
];

const RULE_OF: Record<ZoomMode, RuleMeta> = {
  reflow: reflowTabStopLostRule,
  'text-size': textResizeTabStopLostRule,
};

/** A box in viewport coordinates. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the comparison needs of one stop of engine-keyboard's walk (`WalkStop`). */
export interface ComparedStop {
  index: number;
  selector: string;
  name: string;
  role: string;
  /** Page coordinates. */
  rect: Box;
  /** Viewport coordinates, one tick after Tab moved focus there. */
  client: Box;
  clipped?: boolean;
  transparent?: boolean;
  frame: boolean;
  dropped?: boolean;
  /** elementFromPoint samples: `other` = covered by fixed or sticky author content. */
  hits: readonly ('self' | 'other')[];
}

/** One Tab walk: its stops and why it ended (engine-keyboard's `WalkResult`). */
export interface WalkView {
  stops: readonly ComparedStop[];
  end: WalkEnd;
}

export type HiddenReason = 'off-screen' | 'clipped' | 'transparent' | 'no-size';

/** How a stop looked while it had focus. */
export type StopSight =
  | { kind: 'shown' }
  /** A focus guard (no name, at most 1 px): not a control. */
  | { kind: 'sentinel' }
  /** A script removed focus from it at once. */
  | { kind: 'dropped' }
  | { kind: 'hidden'; reason: HiddenReason }
  /** Every sample point hits fixed or sticky content on top of it. */
  | { kind: 'covered' };

/**
 * How a stop looked while it had focus, in a viewport of this size (pure). Like engine-keyboard's
 * `invisibleFocusStop`, plus covered stops; frames always count as shown.
 */
export function stopSight(
  stop: ComparedStop,
  viewport: { width: number; height: number },
): StopSight {
  if (stop.dropped) return { kind: 'dropped' };
  if (stop.frame) return { kind: 'shown' };
  const { x, y, width, height } = stop.client;
  if (!stop.name.trim() && width <= 1 && height <= 1) return { kind: 'sentinel' };
  if (stop.transparent) return { kind: 'hidden', reason: 'transparent' };
  if (stop.clipped) return { kind: 'hidden', reason: 'clipped' };
  if (width <= 0 || height <= 0) return { kind: 'hidden', reason: 'no-size' };
  if (x + width <= 0 || y + height <= 0 || x >= viewport.width || y >= viewport.height)
    return { kind: 'hidden', reason: 'off-screen' };
  if (stop.hits.length > 0 && stop.hits.every((h) => h === 'other')) return { kind: 'covered' };
  return { kind: 'shown' };
}

/** A control Tab reached at the scan viewport and lost in the new layout. */
export interface TabStopLoss {
  selector: string;
  name: string;
  role: string;
  /** `missing`: Tab no longer reaches it. Otherwise Tab reaches it, but it can't be seen. */
  kind: 'missing' | 'hidden' | 'covered';
  reason?: HiddenReason;
  /** Its stop in the scan viewport's walk. */
  before: { index: number; rect: Box };
  /** Its stop in the new walk, when Tab still reaches it. */
  after?: { index: number; client: Box };
}

export interface WalkComparison {
  losses: TabStopLoss[];
  /**
   * Controls whose presence couldn't be judged: the new walk didn't see the whole Tab order (it
   * hit its cap, a cycle or a frame) and didn't reach them.
   */
  unjudged: number;
  /** Shown stops of the new walk that the scan viewport's walk didn't have: possible replacements. */
  added: ComparedStop[];
}

/** Lowercased, with runs of white space made one space. Pure. */
export const nameKey = (name: string): string => name.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Compares the Tab walk at the scan viewport (`base`) with one in a new layout (`after`), pure.
 * Every control that was shown while it had focus at the scan viewport is looked up in the new
 * walk by selector. When Tab still reaches it there but it is hidden or covered, or Tab doesn't
 * reach it at all and the new walk saw the whole Tab order, it is a loss, unless a stop with the
 * same accessible name is shown in the new walk (a separate small-screen copy of the control).
 */
export function compareWalks(
  base: WalkView,
  after: WalkView,
  viewports: { base: { width: number; height: number }; after: { width: number; height: number } },
): WalkComparison {
  const afterBySelector = new Map<string, ComparedStop>();
  for (const s of after.stops)
    if (!afterBySelector.has(s.selector)) afterBySelector.set(s.selector, s);
  const shownAfter = after.stops.filter((s) => stopSight(s, viewports.after).kind === 'shown');
  const shownNames = new Set(shownAfter.map((s) => nameKey(s.name)).filter(Boolean));
  const baseSelectors = new Set(base.stops.map((s) => s.selector));
  const baseNames = new Set(base.stops.map((s) => nameKey(s.name)).filter(Boolean));
  const losses: TabStopLoss[] = [];
  const seen = new Set<string>();
  let unjudged = 0;
  const complete = after.end === 'wrapped';
  for (const stop of base.stops) {
    if (seen.has(stop.selector)) continue;
    seen.add(stop.selector);
    if (stopSight(stop, viewports.base).kind !== 'shown') continue;
    const key = nameKey(stop.name);
    if (key && shownNames.has(key)) continue;
    const before = { index: stop.index, rect: stop.rect };
    const loss = { selector: stop.selector, name: stop.name, role: stop.role, before };
    const now = afterBySelector.get(stop.selector);
    if (!now) {
      if (complete) losses.push({ ...loss, kind: 'missing' });
      else unjudged++;
      continue;
    }
    const sight = stopSight(now, viewports.after);
    const at = { index: now.index, client: now.client };
    if (sight.kind === 'hidden')
      losses.push({ ...loss, kind: 'hidden', reason: sight.reason, after: at });
    else if (sight.kind === 'covered') losses.push({ ...loss, kind: 'covered', after: at });
  }
  const added = shownAfter.filter(
    (s) => !baseSelectors.has(s.selector) && !baseNames.has(nameKey(s.name)),
  );
  return { losses, unjudged, added };
}

/** What the page says about a new stop: may it lead to the lost controls, and what is it called. */
export interface ToggleFact {
  selector: string;
  name: string;
  /**
   * Worth pressing: a collapsed `aria-expanded`, a closed `<summary>`, `aria-haspopup`,
   * `popovertarget` or `commandfor`, a button with `aria-controls`, or a button whose name says
   * it leads on ("Menu", "More", "Back to the list").
   */
  toggle: boolean;
  /**
   * Lost controls inside what it controls (its `aria-controls`, `popovertarget` or `commandfor`
   * target, or a summary's `<details>`): the control itself, or one with the same name.
   */
  reveals?: number;
  /** Its name says it opens a menu or more ("Menu", "Navigation", "More"). */
  menuLike?: boolean;
  /** A submit button (or `type` left at its `submit` default) inside a form: pressing submits it. */
  submitsForm?: boolean;
}

/**
 * The new stops worth opening, best first, at most `max` (pure): those whose target holds lost
 * controls (most first), then menu-like names, then the rest; ties go to menu-like names, then
 * Tab order.
 */
export function pickToggles(facts: readonly ToggleFact[], max = MAX_TOGGLES): ToggleFact[] {
  const rank = (f: ToggleFact) => ((f.reveals ?? 0) > 0 ? 0 : f.menuLike ? 1 : 2);
  return facts
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => f.toggle)
    .sort(
      (a, b) =>
        rank(a.f) - rank(b.f) ||
        (b.f.reveals ?? 0) - (a.f.reveals ?? 0) ||
        Number(!!b.f.menuLike) - Number(!!a.f.menuLike) ||
        a.i - b.i,
    )
    .slice(0, max)
    .map(({ f }) => f);
}

/**
 * The new stops that may be pressed here: on a recorded flow's page (`flowStep`, which may act for
 * a signed-in account) never one whose name is commit-like or empty (`isSafeToActivateOnFlow`),
 * and never a button that would submit its form (ADR 0035, Amendments 1 and 2). Pure.
 */
export function pressableToggles(
  facts: readonly ToggleFact[],
  flowStep: boolean | undefined,
): ToggleFact[] {
  return flowStep === true
    ? facts.filter((f) => isSafeToActivateOnFlow(f.name) && f.submitsForm !== true)
    : [...facts];
}

/** The tier for a loss: covered, or new controls that may lead to it, need a person (pure). */
export function lossTier(loss: TabStopLoss, newControls: number): 'likely' | 'needs-review' {
  if (loss.kind === 'covered') return 'needs-review';
  return newControls > 0 ? 'needs-review' : 'likely';
}

const quoted = (s: string, max = 60) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`;
};

const what = (loss: TabStopLoss) => {
  const role = loss.role ? loss.role.toLowerCase() : 'control';
  return loss.name.trim() ? `the ${role} ${quoted(loss.name)}` : `the ${role} ${loss.selector}`;
};

const HIDDEN_TEXT: Record<HiddenReason, string> = {
  'off-screen': 'outside the screen, where scrolling does not bring it',
  clipped: 'clipped out of sight by a box around it',
  transparent: 'invisible (opacity 0)',
  'no-size': 'shrunk to nothing',
};

/** Where the new layout is, as the start of a sentence. */
function whereText(mode: ZoomMode): string {
  return mode === 'reflow'
    ? `At ${REFLOW_LAYOUT.width} CSS px wide (400% zoom)`
    : "With the browser's default text size doubled (200%)";
}

const WHO: Record<ZoomMode, string> = {
  reflow: 'Keyboard users who zoom in',
  'text-size': 'Keyboard users who enlarge text',
};

/** What happened to the control in the new layout, as the end of a sentence (pure). */
function lostText(mode: ZoomMode, loss: TabStopLoss, baseViewport: { width: number }): string {
  const base = mode === 'reflow' ? `at ${baseViewport.width} px` : "at the page's own text size";
  if (loss.kind === 'missing')
    return `Tab no longer reaches ${what(loss)}, which it reaches ${base}`;
  if (loss.kind === 'covered')
    return `${what(loss)} is covered by content that stays on screen (a fixed or sticky bar) when Tab moves focus to it`;
  return `Tab still reaches ${what(loss)}, but while it has focus it is ${HIDDEN_TEXT[loss.reason ?? 'off-screen']}`;
}

const listNames = (names: readonly string[]) => {
  const shown = names.slice(0, LISTED_NAMES).map((n) => quoted(n));
  const more = names.length > LISTED_NAMES ? ` and ${names.length - LISTED_NAMES} more` : '';
  return `${shown.join(', ')}${more}`;
};

/** The finding's message (pure). */
export function lossMessage(
  mode: ZoomMode,
  loss: TabStopLoss,
  baseViewport: { width: number },
  context: { added: readonly string[]; opened: readonly string[] },
): string {
  const sentence = `${whereText(mode)}, ${lostText(mode, loss, baseViewport)}.`;
  if (loss.kind === 'covered') return `${sentence} ${WHO[mode]} can't see where focus is.`;
  const replacement = !context.added.length
    ? 'Nothing new appears at this size, such as a menu button, that leads to it.'
    : context.opened.length
      ? `New controls appear at this size (${listNames(context.added)}); opening ${listNames(context.opened)} from the keyboard did not show it.`
      : `New controls appear at this size (${listNames(context.added)}), but none of them is a menu or disclosure button that shows it.`;
  return `${sentence} ${replacement} ${WHO[mode]} lose this function.`;
}

/** The yes/no question for a `needs-review` loss (pure); ends with the question mark. */
export function lossQuestion(
  mode: ZoomMode,
  loss: TabStopLoss,
  baseViewport: { width: number },
  added: readonly string[],
): string {
  const where =
    mode === 'reflow' ? `at ${REFLOW_LAYOUT.width} CSS px wide` : 'with text enlarged to 200%';
  const facts = `${whereText(mode)}, ${lostText(mode, loss, baseViewport)}.`;
  if (loss.kind === 'covered')
    return `${facts} Can keyboard users see it when it has focus ${where}?`;
  const appear = added.length ? ` New controls appear (${listNames(added)}).` : '';
  return `${facts}${appear} Can keyboard users still reach it, or a control that does the same, ${where}?`;
}

/** The finding for one loss (pure). */
export function lossFinding(
  ctx: { url: string; state: string; viewport: { name: string; width: number; height: number } },
  mode: ZoomMode,
  loss: TabStopLoss,
  context: {
    added: readonly string[];
    opened: readonly string[];
    total: number;
    walks: { base: WalkView; after: WalkView };
    focusPath?: FocusStop[];
  },
): Finding {
  const rule = RULE_OF[mode];
  const tier = lossTier(loss, context.added.length);
  return createFinding({
    ruleId: rule.id,
    wcag: rule.wcag,
    tier,
    confidence: tier === 'likely' ? 0.75 : 0.5,
    engine: RUNNER_ENGINE,
    page: { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
    target: {
      selector: loss.selector,
      ...(loss.role ? { role: loss.role } : {}),
      ...(loss.name ? { name: loss.name } : {}),
    },
    message: lossMessage(mode, loss, ctx.viewport, context),
    fix: rule.fix,
    ...(tier === 'needs-review'
      ? { question: lossQuestion(mode, loss, ctx.viewport, context.added) }
      : {}),
    evidence: {
      ...(context.focusPath?.length ? { focusPath: context.focusPath } : {}),
      data: {
        mode,
        ...(mode === 'reflow'
          ? { layout: `${REFLOW_LAYOUT.width}x${REFLOW_LAYOUT.height}` }
          : { textSize: `${TEXT_SIZE_FACTOR * 100}%` }),
        baseViewport: `${ctx.viewport.width}x${ctx.viewport.height}`,
        kind: loss.kind,
        ...(loss.reason ? { reason: loss.reason } : {}),
        before: loss.before,
        ...(loss.after ? { after: loss.after } : {}),
        walk: {
          baseStops: context.walks.base.stops.length,
          baseEnd: context.walks.base.end,
          afterStops: context.walks.after.stops.length,
          afterEnd: context.walks.after.end,
        },
        ...(context.added.length ? { newControls: context.added.slice(0, 10) } : {}),
        ...(context.opened.length ? { opened: context.opened } : {}),
        ...(context.total > MAX_LOSS_FINDINGS ? { lostTotal: context.total } : {}),
      },
    },
  });
}

/** A walk stop as evidence (`FocusStop`), page coordinates rounded (pure). */
export function toPathStop(stop: ComparedStop): FocusStop {
  return {
    index: stop.index,
    selector: stop.selector,
    ...(stop.name ? { name: stop.name } : {}),
    ...(stop.role ? { role: stop.role } : {}),
    rect: {
      x: Math.round(stop.rect.x),
      y: Math.round(stop.rect.y),
      width: Math.round(stop.rect.width),
      height: Math.round(stop.rect.height),
    },
  };
}

/** The visual rule that already reports links and controls gone at 320 px (F102). */
export const REFLOW_CONTENT_LOST = 'visual/reflow-content-lost';

/**
 * Folds `keyboard/reflow-tab-stop-lost` findings into engine-visual's `visual/reflow-content-lost`
 * finding on the same page view when that finding already lists the control as missing (by
 * selector or name): the Tab walk becomes evidence on it (`evidence.data.tabWalk`), so one barrier
 * is reported once. Losses visual didn't see stay. Pure.
 */
export function foldTabWalkLosses(findings: readonly Finding[]): Finding[] {
  const visual = findings.filter((f) => f.ruleId === REFLOW_CONTENT_LOST);
  if (!visual.length) return [...findings];
  const extra = new Map<Finding, Record<string, unknown>[]>();
  const kept: Finding[] = [];
  for (const f of findings) {
    if (f.ruleId !== reflowTabStopLostRule.id) {
      kept.push(f);
      continue;
    }
    const name = nameKey(f.target.name ?? '');
    const host = visual.find(
      (v) =>
        v.page.url === f.page.url &&
        v.page.state === f.page.state &&
        v.page.viewport === f.page.viewport &&
        missingOf(v).some(
          (m) => m.selector === f.target.selector || (!!name && nameKey(m.name ?? '') === name),
        ),
    );
    if (!host) {
      kept.push(f);
      continue;
    }
    const list = extra.get(host) ?? [];
    list.push({
      selector: f.target.selector,
      ...(f.target.name ? { name: f.target.name } : {}),
      kind: f.evidence.data?.['kind'],
    });
    extra.set(host, list);
  }
  return kept.map((f) => {
    const list = extra.get(f);
    if (!list) return f;
    return { ...f, evidence: { ...f.evidence, data: { ...f.evidence.data, tabWalk: list } } };
  });
}

function missingOf(f: Finding): { selector?: string; name?: string }[] {
  const missing = f.evidence.data?.['missing'];
  return Array.isArray(missing)
    ? missing.filter((m): m is { selector?: string; name?: string } => !!m && typeof m === 'object')
    : [];
}

const OptionsSchema = z.object({
  zoomWalkMaxStops: z.number().int().nonnegative().default(DEFAULT_ZOOM_WALK_MAX_STOPS),
});

/** What the config turns on: the Tab presses per walk (0: off) and which layouts (pure). */
export interface ZoomWalkOptions {
  maxStops: number;
  modes: ZoomMode[];
}

/**
 * `keyboard.zoomWalkMaxStops` (default 60; `0` turns the check off) and the visual engine's
 * `reflow` and `textResize` switches, which turn off the matching walk. Never throws: an invalid
 * value uses the default (engine-keyboard reports its own invalid options). Pure.
 */
export function zoomWalkOptions(
  config: Pick<ClearA11yConfig, 'keyboard' | 'visual'>,
): ZoomWalkOptions {
  const parsed = OptionsSchema.safeParse(config.keyboard ?? {});
  const maxStops = parsed.success ? parsed.data.zoomWalkMaxStops : DEFAULT_ZOOM_WALK_MAX_STOPS;
  const visual = (config.visual ?? {}) as Record<string, unknown>;
  const modes: ZoomMode[] = [];
  if (visual['reflow'] !== false) modes.push('reflow');
  if (visual['textResize'] !== false) modes.push('text-size');
  return { maxStops, modes };
}

/**
 * The message of the log line the step writes for each part it times (#507): the pre-check, the
 * walk at the scan viewport and each zoom layout. The benchmark passes a logger that collects these
 * lines to report what the 320 px walk costs next to the walk at the scan viewport.
 */
export const TAB_WALK_TIMING = 'tab walk timing';

/** What was timed: the pre-check, the walk at the scan viewport (`scan`) or a zoom layout. */
export type TabWalkPart = 'precheck' | 'scan' | ZoomMode;

/** Why a zoom layout wasn't walked. */
export type TabWalkSkip = 'time-budget' | 'no-replay' | 'no-layout';

/** The data of one `TAB_WALK_TIMING` log line. */
export interface TabWalkTiming {
  url: string;
  viewport: string;
  state: string;
  part: TabWalkPart;
  /**
   * How long the part took, in ms. For a zoom layout: reloading the page before it (when an earlier
   * layout opened toggles), switching to the layout, the walk, opening toggles and switching back.
   */
  ms: number;
  /** The Tab presses alone, in ms (walks only). */
  walkMs?: number;
  /** Stops the walk reached (walks only). */
  stops?: number;
  /** Why the walk ended (walks only); `max` is the `keyboard.zoomWalkMaxStops` cap. */
  end?: WalkEnd;
  /** Pre-check only: whether the walks run on this page view. */
  ran?: boolean;
  /** A zoom layout that wasn't walked, and why. */
  skipped?: TabWalkSkip;
}

const TIMING_PARTS: readonly string[] = ['precheck', 'scan', 'reflow', 'text-size'];

/** True for the data of a `TAB_WALK_TIMING` log line (pure; the benchmark reads log lines with it). */
export function isTabWalkTiming(
  message: string,
  data: Record<string, unknown> | undefined,
): data is Record<string, unknown> & TabWalkTiming {
  return (
    message === TAB_WALK_TIMING &&
    !!data &&
    typeof data['url'] === 'string' &&
    typeof data['viewport'] === 'string' &&
    typeof data['state'] === 'string' &&
    typeof data['part'] === 'string' &&
    TIMING_PARTS.includes(data['part']) &&
    typeof data['ms'] === 'number' &&
    Number.isFinite(data['ms'])
  );
}

/** Writes one `TAB_WALK_TIMING` line for this page view. */
function logTiming(
  ctx: PageContext,
  timing: Omit<TabWalkTiming, 'url' | 'viewport' | 'state'>,
): void {
  const data: TabWalkTiming = {
    url: ctx.url,
    viewport: ctx.viewport.name,
    state: ctx.state,
    ...timing,
  };
  ctx.log.info(TAB_WALK_TIMING, { ...data });
}

/** The step's time budget on one page: 60% of `timeoutMs`, at most `ZOOM_WALK_MAX_MS`. Pure. */
export const zoomWalkBudgetMs = (timeoutMs: number): number =>
  Math.min(ZOOM_WALK_MAX_MS, Math.floor(timeoutMs * 0.6));

/** About how long one walk of `stops` Tab presses takes, with its layout change, in ms. Pure. */
export const walkCostMs = (stops: number): number => 1_000 + stops * 80;

/** The browser half, injectable for tests. Every call works on `ctx.page`. */
export interface ZoomWalkDeps {
  /** Read-only, on the loaded page: could a narrower layout or bigger text change the Tab order? */
  precheck(ctx: PageContext): Promise<boolean>;
  /** Walks the Tab order from the top of the page with engine-keyboard's walker. */
  walk(ctx: PageContext, maxStops: number): Promise<WalkView>;
  /**
   * Runs `fn` in the layout of `mode` and restores the page after. Undefined, without running
   * `fn`, when the layout can't be made (no CDP, or no text on the page follows the text size).
   */
  inMode<T>(ctx: PageContext, mode: ZoomMode, fn: () => Promise<T>): Promise<T | undefined>;
  /**
   * What these new stops are (in the given order): worth pressing, how many of `losses` their
   * target holds, menu-like names.
   */
  toggles(
    ctx: PageContext,
    selectors: readonly string[],
    losses: readonly TabStopLoss[],
  ): Promise<ToggleFact[]>;
  /** Focuses the control and presses Enter. False when that left the page (another document loaded). */
  open(ctx: PageContext, selector: string): Promise<boolean>;
  /** The losses that the keyboard can now reach (by selector, or a control with the same name), by selector. */
  reachable(ctx: PageContext, losses: readonly TabStopLoss[]): Promise<Set<string>>;
  /**
   * Loads the page again, after toggles were opened (`reloadPageView`: a replay on a flow step).
   * False when no fresh copy is left (the step's share of replays is used up).
   */
  reload(ctx: PageContext): Promise<boolean>;
}

/**
 * The Tab walk at 320 CSS px and at 200% text (see the top of this file). Runs on a fresh load of
 * the page's default state, in every scan viewport, when the page could change with the layout
 * (`precheck`). Three walks of at most `keyboard.zoomWalkMaxStops` presses each, plus up to
 * `MAX_TOGGLES` toggles per layout, inside `zoomWalkBudgetMs`. A layout the budget can't fit, or
 * a walk that stopped before it saw the whole Tab order, is reported incomplete for its rule
 * (ADR 0026). Findings, errors and incomplete reports name the runner.
 */
export function createZoomWalkCheck(deps: ZoomWalkDeps): CrossEngineStep {
  return {
    name: RUNNER_ENGINE,
    mutatesPage: true,
    // On a flow step its reset between layouts is a replay (`reloadPageView`, Amendment 2).
    runsOnFlowSteps: true,
    flowName: 'tab-walk-zoom',
    ruleIds: [RULE_OF.reflow.id, RULE_OF['text-size'].id],
    async worthRunning(ctx) {
      if (!isOwnPageState(ctx)) return false;
      const options = zoomWalkOptions(ctx.config);
      if (!options.maxStops || !modesFor(ctx, options).length) return false;
      const started = Date.now();
      const ran = await deps.precheck(ctx);
      logTiming(ctx, { part: 'precheck', ms: Date.now() - started, ran });
      return ran;
    },
    async run(ctx) {
      if (!isOwnPageState(ctx)) return [];
      const options = zoomWalkOptions(ctx.config);
      const modes = modesFor(ctx, options);
      if (!options.maxStops || !modes.length) return [];
      // Waiting for a replay of a flow step isn't the step's own time (Amendment 2).
      const deadline = deadlineIn(ctx, zoomWalkBudgetMs(ctx.config.timeoutMs));
      const report = (reason: 'time-budget' | 'cap' | 'incomplete', mode: ZoomMode) =>
        ctx.reportIncomplete?.(reason, { ruleId: RULE_OF[mode].id });
      const started = Date.now();
      const base = await deps.walk(ctx, options.maxStops);
      const baseMs = Date.now() - started;
      logTiming(ctx, {
        part: 'scan',
        ms: baseMs,
        walkMs: baseMs,
        stops: base.stops.length,
        end: base.end,
      });
      // What one more walk will take: the estimate, or this walk's own time when it was slower.
      const perWalk = Math.max(walkCostMs(base.stops.length), Math.round(baseMs * 1.3) + 1_500);
      // Stops past the cap weren't compared.
      if (base.end === 'max') for (const mode of modes) report('cap', mode);
      if (!base.stops.length) return [];
      const findings: Finding[] = [];
      let dirty = false;
      for (const mode of modes) {
        if (timeLeftMs(ctx, deadline) < perWalk) {
          report('time-budget', mode);
          logTiming(ctx, { part: mode, ms: 0, skipped: 'time-budget' });
          continue;
        }
        const modeStarted = Date.now();
        if (dirty) {
          if (!(await deps.reload(ctx))) {
            // A flow step with no replay left: this layout isn't walked.
            report('cap', mode);
            logTiming(ctx, { part: mode, ms: Date.now() - modeStarted, skipped: 'no-replay' });
            continue;
          }
          dirty = false;
        }
        let walked: { ms: number; walk: WalkView } | undefined;
        const found = await deps.inMode(ctx, mode, async () => {
          const walkStarted = Date.now();
          const after = await deps.walk(ctx, options.maxStops);
          walked = { ms: Date.now() - walkStarted, walk: after };
          const size = mode === 'reflow' ? REFLOW_LAYOUT : ctx.viewport;
          const cmp = compareWalks(base, after, { base: ctx.viewport, after: size });
          if (cmp.unjudged) report(after.end === 'max' ? 'cap' : 'incomplete', mode);
          if (!cmp.losses.length) return [];
          const facts = cmp.added.length
            ? await deps.toggles(
                ctx,
                cmp.added.map((s) => s.selector),
                cmp.losses,
              )
            : [];
          let open = cmp.losses;
          const opened: string[] = [];
          // On a flow page, a commit-like control is never pressed; it may lead to the rest.
          const pressable = pressableToggles(facts, ctx.flowStep);
          if (pressable.length < facts.filter((f) => f.toggle).length) {
            const skipped = facts.filter((f) => f.toggle && !pressable.includes(f));
            if (pickToggles(skipped).length) {
              report('incomplete', mode);
              return [];
            }
          }
          for (const t of pickToggles(pressable)) {
            if (!open.length) break;
            // A control left unopened may lead to the rest: report nothing rather than guess.
            if (pastDeadline(ctx, deadline)) {
              report('time-budget', mode);
              return [];
            }
            const stayed = await deps.open(ctx, t.selector);
            dirty = true;
            if (!stayed) {
              // The control loaded another page: the rest can't be checked here.
              report('incomplete', mode);
              return [];
            }
            opened.push(t.name || t.selector);
            const now = await deps.reachable(ctx, open);
            open = open.filter((l) => !now.has(l.selector));
          }
          const added = cmp.added.map((s) => s.name || s.selector);
          const focusPath = after.stops.slice(0, FOCUS_PATH_STOPS).map(toPathStop);
          return open.slice(0, MAX_LOSS_FINDINGS).map((loss) =>
            lossFinding(ctx, mode, loss, {
              added,
              opened,
              total: open.length,
              walks: { base, after },
              focusPath,
            }),
          );
        });
        // `walked` is set inside the callback, which TypeScript can't see.
        const w = walked as { ms: number; walk: WalkView } | undefined;
        logTiming(
          ctx,
          w
            ? {
                part: mode,
                ms: Date.now() - modeStarted,
                walkMs: w.ms,
                stops: w.walk.stops.length,
                end: w.walk.end,
              }
            : { part: mode, ms: Date.now() - modeStarted, skipped: 'no-layout' },
        );
        if (found) findings.push(...found);
      }
      return findings;
    },
  };
}

/** The layouts that apply at this viewport: no 320 px walk when the viewport isn't wider. */
function modesFor(ctx: PageContext, options: ZoomWalkOptions): ZoomMode[] {
  return options.modes.filter((m) => m !== 'reflow' || ctx.viewport.width > REFLOW_LAYOUT.width);
}

/** The step runs when the scan has both halves: the keyboard and visual engines. */
export function zoomWalkCheckEnabled(engines: readonly Engine[]): boolean {
  return (
    engines.some((e) => e.name === KEYBOARD_ENGINE) && engines.some((e) => e.name === VISUAL_ENGINE)
  );
}
