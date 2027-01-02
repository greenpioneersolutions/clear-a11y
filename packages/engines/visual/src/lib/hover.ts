import { findHoverTriggers, VIEWPORTS, withZoom, type Page } from '@clear-a11y/browser';
import { compareTiers, type Tier } from '@clear-a11y/core';
import {
  classifyDismissible,
  hoverContentNotDismissibleRule,
} from '../rules/hover-content-not-dismissible.js';
import {
  classifyHoverable,
  hoverContentNotHoverableRule,
} from '../rules/hover-content-not-hoverable.js';
import { classifyOffScreen, hoverContentOffScreenRule } from '../rules/hover-content-off-screen.js';
import {
  classifyPersistent,
  hoverContentNotPersistentRule,
  PERSISTENT_LIVE_QUESTION,
} from '../rules/hover-content-not-persistent.js';
import type { VisualRun } from './context.js';
import { hoverPointCandidates, overlaps, type Box } from './geometry.js';
import {
  coverConfirmed,
  pathSamples,
  pickTriggers,
  pointerPath,
  segmentSteps,
  type HoverMode,
  type Point,
} from './hover-analysis.js';
import { advanceClock, holdClock, releaseClock } from './hover-clock.js';
import {
  hoverZoomLayouts,
  isCutOff,
  offScreenPart,
  onScreenPart,
  pickZoomedCut,
  triggersForLayout,
  type HoverZoomLayout,
  type OffScreenPart,
  type ViewportSize,
} from './hover-zoom.js';
import { markHoverListeners } from './hover-listeners.js';
import { decodePng } from './png.js';
import type { HoverTrigger, NewContent } from './probe.js';
import { findShadowHoverTriggers } from './shadow-hover.js';
import { openIsReplaceable } from './window-open-guard.js';

/** Virtual time for show delays after a hover or a focus (moved forward on the held clock). */
const OPEN_VIRTUAL_MS = 400;
/** Most real time for CSS transitions after it (`settle`: less when nothing animates). */
const OPEN_REAL_MS = 250;
const SETTLE_MS = 150;
/** Virtual time for Escape handlers that close after a transition. */
const ESCAPE_VIRTUAL_MS = 300;
/**
 * Virtual time after the pointer reaches the content, and after a reset: hide delays that the
 * content should have cancelled run here.
 */
const LEAVE_VIRTUAL_MS = 1_000;
/** Rough cost of one trigger in both modes, used against the time budget. */
const TRIGGER_COST_MS = 3_500;
/** Triggers read before grouping, per trigger tested (at least 40). */
const POOL_FACTOR = 8;
/** Time a zoomed layout needs before its first trigger: the resize and the page settling. */
const ZOOM_LAYOUT_MS = 1_500;
/** Rough cost of opening one trigger's content again in a zoomed layout and measuring it. */
const ZOOM_TRIGGER_MS = 1_200;

const HOVER_RULES = [
  hoverContentNotDismissibleRule,
  hoverContentNotHoverableRule,
  hoverContentNotPersistentRule,
  hoverContentOffScreenRule,
];

const probe = <T>(page: Page, fn: () => T): Promise<T> => page.evaluate(fn);

/**
 * Is the content still showing? The same elements, or new ones in the same place (a tooltip that
 * a framework drew again). Other content that appeared meanwhile elsewhere, such as the next slide
 * of a carousel after the clock moved on, doesn't count.
 */
async function stillShown(page: Page, content: readonly NewContent[]): Promise<boolean> {
  const ids = content.map((c) => c.id);
  const same = await page.evaluate((list) => window.__ca11yVisual.visibleIds(list), ids);
  if (same.some(Boolean)) return true;
  const fresh = await probe(page, () => window.__ca11yVisual.newlyVisible());
  return fresh.some((f) => content.some((c) => overlaps(f.box, c.box, 0)));
}

/**
 * Scrolls the element into view and returns a point on it, in viewport coordinates, where the
 * element itself (not something on top of it) is hit: the middle of its box, else the middle of
 * its first line box (a link that wraps across lines), else other points across its box
 * (`hoverPointCandidates`). Undefined when there is none.
 */
export async function hoverPointOf(page: Page, id: number): Promise<Point | undefined> {
  const rects = await page.evaluate((i) => window.__ca11yVisual.hoverRects(i), id);
  if (!rects) return undefined;
  const points = hoverPointCandidates(rects.box, rects.firstLine, rects.viewport);
  if (!points.length) return undefined;
  return page.evaluate(({ i, points }) => window.__ca11yVisual.firstHit(i, points), {
    i: id,
    points,
  });
}

declare global {
  interface Window {
    /** The page's own `window.open`, put back after the hover checks. */
    __ca11yVisualOpen?: typeof window.open;
  }
}

/**
 * Runs the hover checks with the page held in place: main-frame navigations get an empty `204`
 * (a focus handler that loads another page, a context change of its own under 3.2.1), requests
 * other than GET and HEAD are aborted, and `window.open` does nothing (a page's own global
 * `open` is left alone). Everything is put back afterwards.
 */
async function heldInPlace(page: Page, fn: () => Promise<void>): Promise<void> {
  const guard: Parameters<Page['route']>[1] = async (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      await route.abort('blockedbyclient').catch(() => undefined);
      return;
    }
    let mainFrame = false;
    try {
      mainFrame = req.frame() === page.mainFrame();
    } catch {
      // Service worker requests have no frame.
    }
    if (req.isNavigationRequest() && mainFrame) {
      await route.fulfill({ status: 204, body: '' }).catch(() => undefined);
      return;
    }
    await route.fallback().catch(() => undefined);
  };
  await page.route('**/*', guard);
  // A page that declares its own global `open` keeps it: its hover and focus handlers may call it
  // (#583).
  if (await openIsReplaceable(page)) {
    await page.evaluate(() => {
      if (!window.__ca11yVisualOpen) window.__ca11yVisualOpen = window.open;
      const stub = () => null;
      Object.defineProperty(stub, '__ca11yOpenStub', { value: true });
      window.open = stub;
    });
  }
  try {
    await fn();
  } finally {
    await page.unroute('**/*', guard).catch(() => undefined);
    await page
      .evaluate(() => {
        if (window.__ca11yVisualOpen) window.open = window.__ca11yVisualOpen;
        delete window.__ca11yVisualOpen;
      })
      .catch(() => undefined);
  }
}

/**
 * Lets the page paint (two animation frames), then waits for the CSS transitions and animations
 * still running to end, at most `maxMs`. A page with nothing animating moves on after the frames,
 * so most triggers cost no fixed wait. Animation frames are not on the held clock.
 */
export async function settle(page: Page, maxMs: number): Promise<void> {
  const frames = page
    .evaluate(
      (max) =>
        new Promise<number>((done) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              let wait = 0;
              for (const a of document.getAnimations()) {
                if (a.playState !== 'running') continue;
                const timing = a.effect?.getComputedTiming();
                const end = Number(timing?.endTime);
                const now = Number(timing?.localTime ?? 0);
                wait = Math.max(wait, Number.isFinite(end) ? end - now : max);
              }
              done(Math.min(max, Math.max(0, wait)));
            }),
          );
        }),
      maxMs,
    )
    .catch(() => maxMs);
  // A page that paints no frames (hidden, or busy) gets the whole wait and no more.
  const left = await Promise.race([frames, page.waitForTimeout(maxMs).then(() => 0)]);
  if (left > 0) await page.waitForTimeout(left);
}

/** Moves the pointer away, blurs, presses Escape, lets hide delays run, then frees the clock. */
async function reset(page: Page): Promise<void> {
  await page.mouse.move(1, 1);
  await probe(page, () => window.__ca11yVisual.blur());
  await page.keyboard.press('Escape');
  await advanceClock(page, LEAVE_VIRTUAL_MS).catch(() => 0);
  await releaseClock(page).catch(() => undefined);
  await settle(page, SETTLE_MS);
}

interface Opened {
  content: NewContent[];
  /** Where the pointer rests (hover mode), in viewport coordinates. */
  point?: Point;
  /** The element that has focus (focus mode). */
  focusId?: number;
}

/** Is the pointer (hover) or focus (focus mode) still where `open` put it? */
async function stillOn(page: Page, t: HoverTrigger, opened: Opened): Promise<boolean> {
  if (opened.focusId !== undefined) {
    return page.evaluate((id) => window.__ca11yVisual.hasFocus(id), opened.focusId);
  }
  return page.evaluate((id) => window.__ca11yVisual.isHovered(id), t.id);
}

/**
 * Opens the trigger in one mode, with the page's clock held, and returns the content that
 * appeared. Hover: the pointer moves straight onto a point where the trigger itself is hit, in one
 * move (a path with steps crosses other elements, and what they show can move the trigger away),
 * then 1px more so the trigger's own mousemove handlers run. Focus: the keyboard target (the
 * trigger, or the control around, inside or labelled by it) gets focus. What appeared counts only
 * while the pointer or focus is still there.
 */
async function open(run: VisualRun, t: HoverTrigger, mode: HoverMode): Promise<Opened | undefined> {
  const { page } = run.ctx;
  let point: Point | undefined;
  let focusId: number | undefined;
  if (mode === 'hover') {
    point = await hoverPointOf(page, t.id);
    if (!point) return undefined;
  } else {
    focusId = await page.evaluate((id) => window.__ca11yVisual.keyboardTarget(id), t.id);
    if (focusId === undefined) return undefined;
    await page.evaluate((id) => window.__ca11yVisual.viewportBox(id), t.id);
  }
  await probe(page, () => window.__ca11yVisual.snapshotVisible());
  await holdClock(page);
  if (point) {
    await page.mouse.move(point.x, point.y);
    await page.mouse.move(point.x + 1, point.y);
    point = { x: point.x + 1, y: point.y };
  } else if (focusId !== undefined) {
    // `reset` pressed Escape last, so the browser treats this focus as keyboard focus and
    // `:focus-visible` rules apply. Tabbing there instead could pass through a neighbour whose
    // own content stays open and would be taken for this trigger's.
    await page.evaluate((i) => window.__ca11yVisual.focus(i), focusId);
  }
  await advanceClock(page, OPEN_VIRTUAL_MS);
  await settle(page, OPEN_REAL_MS);
  const opened: Opened = {
    content: [],
    ...(point ? { point } : {}),
    ...(focusId !== undefined ? { focusId } : {}),
  };
  if (!(await stillOn(page, t, opened))) {
    run.ctx.log.debug('engine-visual: hover check moved off the trigger', { trigger: t.selector });
    return undefined;
  }
  opened.content = await probe(page, () => window.__ca11yVisual.newlyVisible());
  return opened.content.length ? opened : undefined;
}

const union = (boxes: readonly Box[]): Box | undefined => {
  if (!boxes.length) return undefined;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.width));
  const btm = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: r - x, height: btm - y };
};

async function boxesNow(page: Page, ids: number[]): Promise<Box[]> {
  const out: Box[] = [];
  for (const id of ids) {
    const b = await page.evaluate((i) => window.__ca11yVisual.boxNow(i), id);
    if (b && b.width > 0 && b.height > 0) out.push(b);
  }
  return out;
}

/** A capture of the trigger with its content shown, kept in memory until a finding needs it. */
async function shownShot(run: VisualRun, t: HoverTrigger, content: NewContent[]) {
  if (!run.canSaveShot()) return undefined;
  const area = union(await boxesNow(run.ctx.page, [t.id, ...content.map((c) => c.id)]));
  return area ? (await run.grabViewportArea(area))?.png : undefined;
}

interface Result {
  tier: Tier;
  mode: HoverMode;
  data: Record<string, unknown>;
  shot?: Uint8Array;
  beforeShot?: Uint8Array;
  question?: string;
}

/**
 * Captures the area the content covers with the content hidden for a moment, and says whether
 * text or a control is drawn there (the trigger itself left out). Undefined when the capture
 * fails.
 */
async function coveredArea(
  run: VisualRun,
  t: HoverTrigger,
  content: NewContent[],
): Promise<{ confirmed: boolean; png: Uint8Array } | undefined> {
  const { page } = run.ctx;
  const covering = content.filter((c) => c.obscures);
  const area = union(
    await boxesNow(
      page,
      covering.map((c) => c.id),
    ),
  );
  if (!area) return undefined;
  const ids = covering.map((c) => c.id);
  await page.evaluate((list) => window.__ca11yVisual.setLifted(list, true), ids);
  try {
    // Measured for drawn text or controls: no mask (it would change the pixels). On a flow step
    // that typed a value it is not stored as evidence (ADR 0036, section 4).
    const grab = await run.grabViewportArea(area, 0, false);
    if (!grab) return undefined;
    const img = decodePng(grab.png);
    // The capture is in device pixels: scale the trigger's CSS box to them.
    const scale = img.width / grab.clip.width;
    const trigger = await page.evaluate((id) => window.__ca11yVisual.boxNow(id), t.id);
    const exclude = trigger
      ? {
          x: Math.floor((trigger.x - grab.clip.x) * scale),
          y: Math.floor((trigger.y - grab.clip.y) * scale),
          width: Math.ceil((trigger.width + 1) * scale),
          height: Math.ceil((trigger.height + 1) * scale),
        }
      : undefined;
    return { confirmed: coverConfirmed(img, exclude), png: grab.png };
  } finally {
    await page.evaluate((list) => window.__ca11yVisual.setLifted(list, false), ids);
  }
}

interface ModeResults {
  persistent?: Result;
  dismissible?: Result;
  hoverable?: Result;
  /** The content stayed on its own: the hoverable check may run. */
  persisted: boolean;
  /** The content that appeared first, by probe id. */
  shown?: number[];
  /** It showed the same content as a trigger around it or inside it that was tested already. */
  duplicate?: boolean;
}

/** Persistence and dismissal in one mode (#211 items 2 and 3). */
async function checkMode(
  run: VisualRun,
  t: HoverTrigger,
  mode: HoverMode,
  base: Record<string, unknown>,
  isCopy?: (shown: number[]) => Promise<boolean>,
): Promise<ModeResults | undefined> {
  const { page } = run.ctx;
  let opened = await open(run, t, mode);
  if (!opened) return undefined;
  const shown = opened.content.map((c) => c.id);
  if (isCopy && (await isCopy(shown))) return { persisted: false, shown, duplicate: true };
  const out: ModeResults = { persisted: true, shown };
  const contentSel = (o: Opened) => o.content.map((c) => c.selector).join(', ');
  let shot = await shownShot(run, t, opened.content);

  // Persistent: time moves forward on the held clock while pointer and focus stay put.
  const waitMs = run.config.hoverPersistMs;
  await advanceClock(page, waitMs);
  await settle(page, SETTLE_MS);
  const visible = await stillShown(page, opened.content);
  const persistTier = classifyPersistent({
    appeared: true,
    visibleAfterWait: visible,
    live: opened.content.every((c) => c.live),
    stillOnTrigger: await stillOn(page, t, opened),
  });
  out.persisted = visible;
  if (persistTier) {
    out.persistent = {
      tier: persistTier,
      mode,
      data: { ...base, content: contentSel(opened), mode, waitedMs: waitMs, clock: 'controlled' },
      ...(shot ? { shot } : {}),
      ...(persistTier === 'needs-review' ? { question: PERSISTENT_LIVE_QUESTION } : {}),
    };
  }
  if (!visible) {
    await reset(page);
    opened = await open(run, t, mode);
    if (!opened) return out;
    shot = await shownShot(run, t, opened.content);
  }

  // Dismissible: Escape hides it without moving pointer or focus.
  const obscures = opened.content.some((c) => c.obscures);
  const isError = opened.content.every((c) => c.isError);
  if (obscures && !isError) {
    await page.keyboard.press('Escape');
    await advanceClock(page, ESCAPE_VIRTUAL_MS);
    await settle(page, SETTLE_MS);
    const visibleAfterEscape = await stillShown(page, opened.content);
    // Only content that stayed is captured, to confirm it covers text or a control on screen.
    const covered = visibleAfterEscape ? await coveredArea(run, t, opened.content) : undefined;
    const tier = classifyDismissible({
      obscures,
      isError,
      visibleAfterEscape,
      coverOnScreen: covered?.confirmed,
    });
    if (tier) {
      out.dismissible = {
        tier,
        mode,
        data: {
          ...base,
          content: contentSel(opened),
          mode,
          pressed: 'Escape',
          ...(covered ? { coveredOnScreen: covered.confirmed } : {}),
        },
        ...(shot ? { shot } : {}),
        ...(covered ? { beforeShot: covered.png } : {}),
      };
    }
  }
  return out;
}

/**
 * Hoverable, hover mode only (#211 item 4): the pointer moves from the trigger onto the content.
 * When the two boxes touch, the path stays inside them (`pointerPath`) and hit tests along it are
 * taken first; then content that vanishes is proven not hoverable.
 *
 * With `onScreen` (the zoomed pass, #211 lead 2) the pointer aims at the part of the content
 * inside that viewport, so it never leaves the screen.
 */
async function checkHoverable(
  run: VisualRun,
  t: HoverTrigger,
  base: Record<string, unknown>,
  onScreen?: ViewportSize,
): Promise<Result | undefined> {
  const { page } = run.ctx;
  await reset(page);
  const opened = await open(run, t, 'hover');
  const target = opened?.content[0];
  if (!opened?.point || !target) return undefined;
  const [triggerBox] = await boxesNow(page, [t.id]);
  const [fullBox] = await boxesNow(page, [target.id]);
  const contentBox = fullBox && onScreen ? onScreenPart(fullBox, onScreen) : fullBox;
  if (!triggerBox || !contentBox) return undefined;
  const path = pointerPath(triggerBox, contentBox, opened.point);
  const contentIds = opened.content.map((c) => c.id);
  const misses = await page.evaluate(
    ({ points, id, ids }) => window.__ca11yVisual.pathMisses(points, id, ids),
    { points: pathSamples(path.points), id: t.id, ids: contentIds },
  );
  const shot = await shownShot(run, t, opened.content);
  for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1] as Point;
    const b = path.points[i] as Point;
    await page.mouse.move(b.x, b.y, { steps: segmentSteps(a, b) });
  }
  await advanceClock(page, LEAVE_VIRTUAL_MS);
  await settle(page, SETTLE_MS);
  const tier = classifyHoverable({
    appearedOnHover: true,
    visibleWhenPointerOnContent: await stillShown(page, opened.content),
    pathInside: path.inside,
    pathClean: misses === 0,
  });
  if (!tier) return undefined;
  return {
    tier,
    mode: 'hover',
    data: {
      ...base,
      content: target.selector,
      mode: 'hover',
      gapPx: path.gap,
      pathInsideBoxes: path.inside,
      pathPointsOffTarget: misses,
    },
    ...(shot ? { shot } : {}),
  };
}

/** The most severe result, with every mode that failed. */
function worst(results: (Result | undefined)[]): (Result & { modes: HoverMode[] }) | undefined {
  const failed = results.filter((r): r is Result => !!r);
  const first = failed.reduce<Result | undefined>(
    (best, r) => (!best || compareTiers(r.tier, best.tier) < 0 ? r : best),
    undefined,
  );
  if (!first) return undefined;
  return { ...first, modes: [...new Set(failed.map((r) => r.mode))] };
}

const how = (mode: HoverMode) => (mode === 'hover' ? 'hovering' : 'focusing');
const holder = (mode: HoverMode) => (mode === 'hover' ? 'pointer' : 'focus');

async function emit(
  run: VisualRun,
  t: HoverTrigger,
  kind: 'persistent' | 'dismissible' | 'hoverable',
  r: (Result & { modes: HoverMode[] }) | undefined,
): Promise<void> {
  if (!r) return;
  const content = String(r.data['content'] ?? '');
  const both = r.modes.length > 1 ? ' (on hover and on focus)' : '';
  const rule =
    kind === 'persistent'
      ? hoverContentNotPersistentRule
      : kind === 'dismissible'
        ? hoverContentNotDismissibleRule
        : hoverContentNotHoverableRule;
  const screenshot = await run.saveShot(rule.id.replace('/', '-'), r.shot);
  const beforeScreenshot = await run.saveShot(`${rule.id.replace('/', '-')}-covered`, r.beforeShot);
  const secs = Math.round(run.config.hoverPersistMs / 100) / 10;
  const message =
    kind === 'persistent'
      ? `Content that appears when ${how(r.mode)} ${t.selector} (${content}) disappears within ${secs} seconds${both} although the ${holder(r.mode)} has not moved. Slow readers lose it.`
      : kind === 'dismissible'
        ? `Content that appears when ${how(r.mode)} ${t.selector} (${content})${both} covers other content and does not close when Escape is pressed. People using magnification can't see what it hides without moving away.`
        : r.tier === 'violation'
          ? `Content that appears when hovering ${t.selector} (${content}) disappears when the pointer moves onto it, although the pointer never left the trigger or the content on the way. People using screen magnifiers can't read it.`
          : `Content that appears when hovering ${t.selector} (${content}) disappears when the pointer moves onto it${typeof r.data['gapPx'] === 'number' && (r.data['gapPx'] as number) > 0 ? ` across a ${String(r.data['gapPx'])}px gap` : ''}. People using screen magnifiers can't read it.`;
  await run.emit(rule, {
    selector: t.selector,
    tier: r.tier,
    message,
    evidence: {
      ...(screenshot ? { screenshot } : {}),
      data: {
        ...r.data,
        modes: r.modes,
        ...(beforeScreenshot ? { beforeScreenshot } : {}),
      },
    },
    ...(r.question ? { question: r.question } : {}),
  });
}

/** A trigger tested already, with the content its hover showed. */
interface Tested {
  id: number;
  shown: number[];
}

/**
 * Tests one trigger in hover mode and in focus mode, then reports each requirement once. A trigger
 * whose hover shows the same content as a tested trigger around it or inside it (a wrapper and
 * its button) is the same component and stops there.
 */
async function testTrigger(
  run: VisualRun,
  t: HoverTrigger,
  base: Record<string, unknown>,
  tested: Tested[],
): Promise<boolean> {
  const { page } = run.ctx;
  const isCopy = async (shown: number[]): Promise<boolean> => {
    const same = tested.filter(
      (x) => x.shown.length === shown.length && x.shown.every((id) => shown.includes(id)),
    );
    if (!same.length) return false;
    return page
      .evaluate(({ id, others }) => window.__ca11yVisual.nestedWith(id, others), {
        id: t.id,
        others: same.map((x) => x.id),
      })
      .catch(() => false);
  };
  const hover = await attempt(run, t, 'hover', () => checkMode(run, t, 'hover', base, isCopy));
  if (hover?.duplicate) {
    run.ctx.log.debug('engine-visual: hover trigger repeats a tested one', { trigger: t.selector });
    return false;
  }
  if (hover?.shown) tested.push({ id: t.id, shown: hover.shown });
  await reset(page);
  // Content that hover shows but focus doesn't is a 2.1.1 problem (keyboard/hover-only-content),
  // not reported here.
  const focus = await attempt(run, t, 'focus', () => checkMode(run, t, 'focus', base));
  await emit(run, t, 'persistent', worst([hover?.persistent, focus?.persistent]));
  await emit(run, t, 'dismissible', worst([hover?.dismissible, focus?.dismissible]));
  if (hover?.persisted && !run.outOfTime(TRIGGER_COST_MS / 3)) {
    const hoverable = await attempt(run, t, 'hoverable', () => checkHoverable(run, t, base));
    await emit(run, t, 'hoverable', worst([hoverable]));
  }
  return !!(hover?.shown?.length || focus?.shown?.length);
}

/** Runs one step of a trigger's test; a failure is logged and loses only that step's results. */
async function attempt<T>(
  run: VisualRun,
  t: HoverTrigger,
  step: string,
  fn: () => Promise<T | undefined>,
): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    run.ctx.log.warn('engine-visual: hover check step failed', {
      trigger: t.selector,
      step,
      error: String(err),
    });
    return undefined;
  }
}

// --- The magnifier case (#211 lead 2) ----------------------------------------------------------

/** One trigger's content opened again in a zoomed layout, and found partly off screen. */
interface ZoomedResult {
  kind: HoverZoomLayout['kind'];
  layout: HoverZoomLayout;
  part: OffScreenPart;
  axis: 'x' | 'y';
  mode: HoverMode;
  tier: Tier;
  content: string;
  shot?: Uint8Array;
  hoverable?: Result;
}

/**
 * Opens the trigger's content again in the zoomed layout the page shows (hover mode, else focus
 * mode) and measures how much of it falls outside the viewport (`offScreenPart`). Content partly
 * off screen in hover mode gets the hoverable check in the same layout, aimed at its part on
 * screen: when that proves the content closes (F95), the finding is a `violation`.
 */
async function measureZoomed(
  run: VisualRun,
  t: HoverTrigger,
  layout: HoverZoomLayout,
  base: Record<string, unknown>,
  refresh: () => Promise<void>,
): Promise<ZoomedResult | undefined> {
  const { page } = run.ctx;
  let mode: HoverMode = 'hover';
  let opened = await open(run, t, mode);
  if (!opened) {
    await reset(page);
    mode = 'focus';
    opened = await open(run, t, mode);
  }
  if (!opened) return undefined;
  const ids = opened.content.map((c) => c.id);
  const ink = await page.evaluate((list) => window.__ca11yVisual.hoverInk(list), ids);
  if (!ink) return undefined;
  const extent = await probe(page, () => window.__ca11yVisual.pageExtent());
  const viewport = { width: extent.width, height: extent.height };
  const axis = extent.vertical ? 'y' : 'x';
  const part = offScreenPart(ink, viewport, axis);
  if (!isCutOff(part)) return undefined;
  const content = opened.content.map((c) => c.selector).join(', ');
  const shot = await shownShot(run, t, opened.content);
  // A screenshot may have put the page's own pixel ratio back.
  await refresh();
  let hoverable: Result | undefined;
  if (mode === 'hover' && !run.outOfTime(TRIGGER_COST_MS / 3)) {
    hoverable = await attempt(run, t, 'zoomed hoverable', () =>
      checkHoverable(run, t, base, viewport),
    );
    await refresh();
  }
  const tier = classifyOffScreen({ cutOff: true, hoverable: hoverable?.tier }) ?? 'likely';
  return {
    kind: layout.kind,
    layout,
    part,
    axis,
    mode,
    tier,
    content,
    ...(shot ? { shot } : {}),
    ...(hoverable ? { hoverable } : {}),
  };
}

const dimsOf = (l: { width: number; height: number }) => `${l.width} × ${l.height}`;

/** Where the zoomed finding was measured, as the start of its message. */
function zoomedWhere(layout: HoverZoomLayout): string {
  return layout.kind === 'zoom' && layout.window
    ? `At 200% zoom of a ${dimsOf(layout.window)} window (the page gets ${dimsOf(layout)} CSS px)`
    : `At ${layout.width} CSS px wide (400% zoom)`;
}

async function emitOffScreen(
  run: VisualRun,
  t: HoverTrigger,
  base: Record<string, unknown>,
  results: readonly ZoomedResult[],
): Promise<void> {
  const r = pickZoomedCut(results, (c) => (c.tier === 'violation' ? 0 : 1));
  if (!r) return;
  const { part } = r;
  const [startEdge, endEdge, extent] =
    r.axis === 'x' ? ['left', 'right', 'wide'] : ['top', 'bottom', 'tall'];
  const side =
    part.before > 0 && part.after > 0
      ? 'past both edges of the screen'
      : part.before > 0
        ? `past the ${startEdge} edge of the screen`
        : `past the ${endEdge} edge of the screen`;
  const larger = part.larger
    ? ` is ${Math.round(part.size)}px ${extent}, more than the ${part.span}px screen, and`
    : '';
  const proof =
    r.tier === 'violation'
      ? ' Moving the pointer onto it closes it, although the pointer never leaves the trigger or the content, so the rest cannot be brought into view while it is open.'
      : '';
  const message = `${zoomedWhere(r.layout)}, content that appears when ${how(r.mode)} ${t.selector} (${r.content})${larger} runs ${Math.round(part.hidden)}px ${side}. People who zoom in or use a screen magnifier can't read all of it.${proof}`;
  const screenshot = await run.saveShot(hoverContentOffScreenRule.id.replace('/', '-'), r.shot);
  const h = r.hoverable?.data;
  await run.emit(hoverContentOffScreenRule, {
    selector: t.selector,
    tier: r.tier,
    message,
    evidence: {
      ...(screenshot ? { screenshot } : {}),
      data: {
        ...base,
        content: r.content,
        mode: r.mode,
        layout: `${r.layout.width}x${r.layout.height}`,
        ...(r.layout.window
          ? { window: `${r.layout.window.width}x${r.layout.window.height}` }
          : {}),
        offScreenPx: part.hidden,
        offScreenBefore: part.before,
        offScreenAfter: part.after,
        contentPx: part.size,
        viewportPx: part.span,
        largerThanViewport: part.larger,
        layoutsCut: results.map((x) => `${x.layout.width}x${x.layout.height}`),
        ...(h
          ? {
              hoverable: r.hoverable?.tier,
              gapPx: h['gapPx'],
              pathInsideBoxes: h['pathInsideBoxes'],
              pathPointsOffTarget: h['pathPointsOffTarget'],
            }
          : {}),
      },
    },
  });
}

/**
 * SC 1.4.13 for people who zoom (#211 lead 2): opens the content of each trigger whose content
 * showed at full size again in the 200% zoom layout (`zoomLayouts`, through `withZoom`), in the
 * 320 × 256 reflow viewport and, for content that fit in both, in the 512 × 320 zoom layout
 * (200% of a 1024 × 640 window), and reports content partly off screen there
 * (`visual/hover-content-off-screen`). Only triggers the full-size pass tested are opened, so the
 * trigger cap holds; each layout and each trigger is weighed against the time budget first. A
 * layout where the page itself scrolls sideways is left to the reflow checks and marks the page
 * view incomplete for the rule (ADR 0026). The viewport is put back afterwards.
 */
async function checkZoomedHover(
  run: VisualRun,
  triggers: readonly HoverTrigger[],
  base: Record<string, unknown>,
): Promise<void> {
  const { page, viewport } = run.ctx;
  const layouts = hoverZoomLayouts(viewport, VIEWPORTS.reflow);
  if (!triggers.length || !layouts.length) return;
  const found = new Map<HoverTrigger, ZoomedResult[]>();
  const measureAll = async (
    layout: HoverZoomLayout,
    list: readonly HoverTrigger[],
    refresh: () => Promise<void>,
  ) => {
    await reset(page);
    const extent = await probe(page, () => window.__ca11yVisual.pageExtent());
    const sideways = extent.vertical
      ? extent.scrollHeight > extent.height + 1
      : extent.scrollWidth > extent.width + 1;
    if (sideways) {
      run.ctx.log.debug('engine-visual: page scrolls sideways in a zoomed layout', {
        layout: `${layout.width}x${layout.height}`,
      });
      run.ctx.reportIncomplete?.('incomplete', { ruleId: hoverContentOffScreenRule.id });
      return;
    }
    for (const t of list) {
      if (run.outOfTime(ZOOM_TRIGGER_MS)) break;
      try {
        const r = await measureZoomed(
          run,
          t,
          layout,
          { ...base, trigger: t.selector, source: t.source },
          refresh,
        );
        if (r) found.set(t, [...(found.get(t) ?? []), r]);
      } catch (err) {
        run.ctx.log.warn('engine-visual: zoomed hover check failed on a trigger', {
          trigger: t.selector,
          layout: `${layout.width}x${layout.height}`,
          error: String(err),
        });
      } finally {
        await reset(page);
      }
    }
  };
  try {
    for (const layout of layouts) {
      // The extra 512 × 320 layout opens only content that fit in the others.
      const list = triggersForLayout(layout, triggers, (t) => found.has(t));
      if (!list.length) continue;
      if (run.outOfTime(ZOOM_LAYOUT_MS + ZOOM_TRIGGER_MS)) break;
      if (layout.kind === 'zoom' && layout.window) {
        // Browser zoom: half the CSS px and twice the device pixel ratio, as text resize does.
        const zoomed = await withZoom(
          page,
          2,
          async (zoom) => {
            await measureAll(layout, list, zoom.refresh);
            return true;
          },
          { window: layout.window, settle: (p) => settle(p, SETTLE_MS) },
        );
        if (zoomed) continue;
      }
      // The reflow viewport, or no CDP (not Chromium): the narrower viewport alone.
      await page.setViewportSize({ width: layout.width, height: layout.height });
      await settle(page, SETTLE_MS);
      await measureAll(layout, list, async () => undefined);
    }
  } catch (err) {
    run.ctx.log.warn('engine-visual: zoomed hover check failed', { error: String(err) });
  } finally {
    await page.setViewportSize({ width: viewport.width, height: viewport.height }).catch(() => 0);
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => 0);
    await settle(page, SETTLE_MS);
  }
  for (const [t, results] of found) {
    await emitOffScreen(run, t, { ...base, trigger: t.selector, source: t.source }, results);
  }
}

/**
 * Hover and focus triggers on the page, at most `pool`: the shared discovery in
 * `@clear-a11y/browser` (stylesheet rules, `aria-describedby`, tooltip data attributes, navigation
 * fly-outs) plus engine-visual's own sources (the reveal rules of open shadow roots, hover and
 * focus listeners read over CDP, hidden `role="tooltip"`, hint popovers, `aria-haspopup` in
 * navigation). A failed read of one source leaves the others.
 *
 * A hover or focus listener inside a closed shadow root is a trigger whose content page scripts
 * can't read: the page view is then reported incomplete for the hover rules (ADR 0026), so a
 * finding there is never taken as fixed.
 */
export async function discoverHoverTriggers(run: VisualRun, pool: number): Promise<HoverTrigger[]> {
  const { page } = run.ctx;
  const shared = await findHoverTriggers(page, {
    max: pool,
    sources: ['css', 'describedby', 'data-attr', 'nested-list'],
    events: ['hover', 'focus'],
  }).catch(() => []);
  // Web components (#211 lead 1): `:host(:hover) .tip` and in-root `:hover` reveal rules.
  const shadow = await findShadowHoverTriggers(page, pool).catch(() => [] as string[]);
  const listeners = await markHoverListeners(page, pool).catch(() => ({ marked: 0, failed: true }));
  if (listeners.failed) run.ctx.log.debug('engine-visual: hover listener read failed');
  const closed = await probe(page, () => window.__ca11yVisual.hoverClosedCount()).catch(() => 0);
  if (closed > 0) {
    run.ctx.log.debug('engine-visual: hover listeners in closed shadow roots', { count: closed });
    for (const rule of HOVER_RULES) run.ctx.reportIncomplete?.('incomplete', { ruleId: rule.id });
  }
  return page.evaluate(({ list, n }) => window.__ca11yVisual.hoverCandidates(list, n), {
    list: [
      ...shared.map((s) => ({ selector: s.selector, source: s.source })),
      ...shadow.map((selector) => ({ selector, source: 'css' as const })),
    ],
    n: pool,
  });
}

/**
 * SC 1.4.13: finds hover and focus triggers, picks one per component first, and tests the three
 * requirements in hover mode and in focus mode, with the page's timers on a controlled clock.
 */
/**
 * The components a page's default state tested, per page and viewport, kept by one engine
 * instance (one scan). The page's other states (a menu or a dialog opened) test only triggers of
 * other components: a tooltip behaves the same whichever unrelated part of the page is open, and
 * testing every trigger again in every state multiplied the cost by the number of states.
 */
export class HoverMemory {
  private readonly pages = new Map<string, Set<string>>();

  constructor(private readonly maxPages = 500) {}

  private static key(ctx: VisualRun['ctx']): string {
    return `${ctx.viewport.name}|${ctx.url}`;
  }

  /** Signatures tested in the default state of this page and viewport, if it ran first. */
  testedInDefault(ctx: VisualRun['ctx']): ReadonlySet<string> | undefined {
    return ctx.state === 'default' ? undefined : this.pages.get(HoverMemory.key(ctx));
  }

  record(ctx: VisualRun['ctx'], signatures: Iterable<string>): void {
    if (ctx.state !== 'default') return;
    const key = HoverMemory.key(ctx);
    this.pages.delete(key);
    this.pages.set(key, new Set(signatures));
    // The oldest page goes first; a scan only comes back to a page for its other states.
    if (this.pages.size > this.maxPages) {
      const oldest = this.pages.keys().next().value;
      if (oldest !== undefined) this.pages.delete(oldest);
    }
  }
}

export async function checkHoverContent(
  run: VisualRun,
  discover: (run: VisualRun, pool: number) => Promise<HoverTrigger[]> = discoverHoverTriggers,
  memory?: HoverMemory,
): Promise<void> {
  const { page } = run.ctx;
  const max = run.config.maxHoverTriggers;
  if (max <= 0) return;
  const found = await discover(run, Math.max(40, max * POOL_FACTOR));
  const seen = memory?.testedInDefault(run.ctx);
  const candidates = seen ? found.filter((t) => !seen.has(t.signature)) : found;
  if (!candidates.length) {
    memory?.record(run.ctx, []);
    return;
  }
  const pick = pickTriggers(candidates, max);
  run.ctx.log.debug('engine-visual: hover triggers', {
    found: pick.found,
    components: pick.groups,
    tested: pick.picked.length,
  });
  // Whole components left untested are unchecked items (ADR 0026); copies of a tested one are not.
  if (pick.groupsLeft > 0) {
    for (const rule of HOVER_RULES) run.ctx.reportIncomplete?.('cap', { ruleId: rule.id });
  }
  const base = {
    triggersFound: pick.found,
    components: pick.groups,
    triggersTested: pick.picked.length,
  };
  if (!pick.picked.length || run.outOfTime(TRIGGER_COST_MS)) return;
  // A trigger inside another (a button in a wrapper that both reveal the tooltip) goes first, so
  // the wrapper, when it shows the same content, stops after one hover.
  const wraps = await page
    .evaluate(
      (ids) => window.__ca11yVisual.wrapsOther(ids),
      pick.picked.map((t) => t.id),
    )
    .catch(() => pick.picked.map(() => false));
  const order = [
    ...pick.picked.filter((_, i) => !wraps[i]),
    ...pick.picked.filter((_, i) => wraps[i]),
  ];
  const tested: Tested[] = [];
  const done = new Set<string>();
  /** Triggers whose content showed, in hover or focus mode: opened again when zoomed. */
  const showed: HoverTrigger[] = [];
  await heldInPlace(page, async () => {
    await reset(page);
    for (const t of order) {
      if (run.outOfTime(TRIGGER_COST_MS)) {
        run.ctx.log.debug('engine-visual: hover budget exhausted', { trigger: t.selector });
        break;
      }
      done.add(t.signature);
      try {
        if (await testTrigger(run, t, { ...base, trigger: t.selector, source: t.source }, tested))
          showed.push(t);
      } catch (err) {
        // One trigger that fails (a page that navigates or throws) leaves the others.
        run.ctx.log.warn('engine-visual: hover check failed on a trigger', {
          trigger: t.selector,
          error: String(err),
        });
      } finally {
        await reset(page);
      }
    }
    // The magnifier case (#211 lead 2), inside the same trigger cap and time budget.
    await checkZoomedHover(run, showed, base);
  });
  memory?.record(run.ctx, done);
}
