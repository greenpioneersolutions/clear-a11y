import type { Page } from '@clear-a11y/browser';
import type { FocusStop } from '@clear-a11y/core';
import {
  clearFocusLog,
  describeActive,
  focusedSelector,
  installFocusLog,
  resetFocusToTop,
  startBefore,
  type ActiveInfo,
  type DescribeOptions,
} from './page-scripts.js';

/** One stop of a focus walk: the evidence shape (`FocusStop`) plus what the checks need. */
export interface WalkStop extends ActiveInfo {
  /** Position in the walk, 0-based. */
  index: number;
}

export type WalkEnd =
  /**
   * Focus left the document (browser UI / body) with nothing receiving it: the whole Tab order
   * was seen. Focus that a script removed from the element Tab reached is a `dropped` stop instead.
   */
  | 'wrapped'
  /**
   * A stop repeated: Tab is circling. Also when a script moved focus back to a stop the walk had
   * already visited, a moment after a press (the repeat is the last `sequence` entry).
   */
  | 'cycle'
  /** Used all `maxStops` presses without wrapping, cycling or getting stuck in a frame. */
  | 'max'
  /** Focus stayed inside an iframe we can't look into. */
  | 'frame';

export interface WalkResult {
  stops: WalkStop[];
  /** Selector per Tab press (null = focus left the document), including the repeat that ended a cycle. */
  sequence: (string | null)[];
  end: WalkEnd;
  /** The walk started from the top of the document (false when the page behind a modal is inert). */
  fromTop: boolean;
  /**
   * A script put focus back on an earlier stop (`to`) a moment after Tab reached `from`: the walk
   * ended there as a `cycle`.
   */
  lateReturn?: { from: string; to: string };
  /**
   * Tab got stuck in a loop and the walk went on past it (`WalkOptions.afterCycle`): the place Tab
   * continues from was moved by script to just before the first tabbable element after the loop,
   * and the walk pressed Tab from there. `end` tells how that second part ended. The loop itself
   * is the first repeat in `sequence` (`detectCycle`).
   */
  resumed?: WalkResume;
}

/** Where the walk went on past a Tab loop (`WalkResult.resumed`). */
export interface WalkResume {
  /** Index in `stops` of the first stop Tab reached after the move. */
  at: number;
  /** Length of `sequence` before the move: the loop and its repeat are all before it. */
  sequenceAt: number;
  /** The element the place Tab continues from was put in front of. */
  target: string;
}

export interface WalkOptions {
  maxStops: number;
  /** Selector of the open overlay in this state, so stops can be marked `inOverlay`. */
  overlaySelector?: string | null;
  /** 'Tab' (default) or 'Shift+Tab'. */
  key?: 'Tab' | 'Shift+Tab';
  /**
   * Called while each new stop has focus. It may blur, but must leave the stop focused. Not
   * called for `dropped` stops: they lost focus before the walk read them.
   */
  onStop?: (stop: WalkStop) => Promise<void>;
  /**
   * Called after every Tab press with what has focus one tick later (null = body / outside the
   * document; a `dropped` stop when a script removed focus from the element Tab reached), before
   * `onStop`. Used to see what the press itself caused (SC 3.2.1).
   */
  onPress?: (info: ActiveInfo | null, press: number) => Promise<void>;
  /**
   * Least time between two presses, in ms (default `MIN_PRESS_GAP_MS`). Only the part the
   * callbacks didn't already use is waited.
   */
  pressGapMs?: number;
  /**
   * Called once, the first time Tab cycles, with the walk so far (`end: 'cycle'`), while the page
   * is as the loop left it (the trap check runs here). Returns the element to go on from (the
   * first tabbable element after the loop, `nextAfterLoop`), or null to end the walk there. The
   * walk then moves the place Tab continues from to just before that element (`startBefore`) and
   * goes on pressing Tab, so the rest of the page is still checked. Only one loop is walked past.
   */
  afterCycle?: (sofar: WalkResult) => Promise<string | null>;
  /** Called right after the walk moved past a loop, before the next press. */
  onResumed?: () => Promise<void>;
}

/** Most Tab presses spent inside one iframe before giving up on it. */
const MAX_FRAME_PRESSES = 50;
/** Most extra Tab presses spent inside one element's own controls (a media player, a date input) before calling it a cycle. */
const MAX_INNER_PRESSES = 20;
/**
 * Least time between two Tab presses of the walk. A person presses Tab at most every ~100 ms, so
 * a page's deferred focus code (a blur handler that puts focus back with `setTimeout`, a focus
 * move on the next animation frame) has run before the next press. Pressing faster would reach
 * stops a person never can and miss traps built that way (W3C ACT 80af7b).
 */
export const MIN_PRESS_GAP_MS = 50;
/**
 * How long the trap check waits, after a press that seems to leave the loop, for a script to put
 * focus back before it calls it a way out.
 */
export const LATE_FOCUS_MS = 100;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function toWalkStop(info: ActiveInfo, index: number): WalkStop {
  return { ...info, index };
}

/** Evidence-friendly copy of a stop (just the `FocusStop` fields). */
export function toFocusStop(stop: WalkStop, backward = false): FocusStop {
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
    ...(backward ? { backward: true } : {}),
  };
}

/** Why nobody can see a stop while it has focus. */
export type HiddenReason =
  /** Clipped to nothing: `clip`, `clip-path: inset(50%)`, or a parent's `overflow` with no room for it. */
  | 'clipped'
  /** Its box is entirely outside the viewport after Tab moved to it (off-screen or off-canvas). */
  | 'off-screen'
  /** `opacity: 0` on the element or a parent. */
  | 'transparent'
  /** Zero width or height. */
  | 'no-size';

/** How a stop can be looked at for keyboard/focus-not-visible. */
export type StopVisibility =
  /** On screen and big enough: compare a crop around it, focused and unfocused. */
  | { kind: 'measurable' }
  /** Nobody can see the element itself while it has focus. */
  | { kind: 'hidden'; reason: HiddenReason }
  /** Seen, but under 4 px on a side: too small to compare crops reliably. Skipped. */
  | { kind: 'too-small' }
  /**
   * A focus guard: an element with no accessible name and no more than 1 px on each side, such as
   * the sentinels a focus-trap library puts around a dialog. Skipped: it isn't a control.
   */
  | { kind: 'sentinel' };

/**
 * Pure: separates a stop that is visually hidden while it has focus from one that is only too
 * small to compare. Reads the stop as the walk saw it, one tick after Tab moved focus to it, so
 * a skip link that appears on `:focus` is on screen by then. Frames are always `measurable`:
 * their own page draws the indicator. One element gets one finding for hidden focus, from
 * keyboard/focus-not-visible (`docs/decisions/2026-12-19-invisible-focus-one-finding.md`).
 */
export function invisibleFocusStop(
  stop: Pick<
    ActiveInfo,
    'name' | 'client' | 'visible' | 'tiny' | 'frame' | 'clipped' | 'transparent'
  >,
  viewport: { width: number; height: number },
): StopVisibility {
  if (stop.frame) return { kind: 'measurable' };
  const { x, y, width, height } = stop.client;
  if (!stop.name.trim() && width <= 1 && height <= 1) return { kind: 'sentinel' };
  if (stop.transparent) return { kind: 'hidden', reason: 'transparent' };
  if (stop.clipped) return { kind: 'hidden', reason: 'clipped' };
  if (width <= 0 || height <= 0) return { kind: 'hidden', reason: 'no-size' };
  if (x + width <= 0 || y + height <= 0 || x >= viewport.width || y >= viewport.height) {
    return { kind: 'hidden', reason: 'off-screen' };
  }
  if (stop.tiny) return { kind: 'too-small' };
  return { kind: 'measurable' };
}

/**
 * Walks the Tab order with real key presses, from the top of the document, until focus leaves
 * the document, a stop repeats, or `maxStops` is reached. Never predicts the order from
 * tabindex or DOM order: shadow DOM, inert, iframes and CSS all change it.
 *
 * Each press is read one tick later (after one macrotask). When a script removed focus from the
 * element Tab reached (failure F55), that element is recorded as a `dropped` stop and the walk
 * goes on: the browser keeps its place in the Tab order, so the next Tab moves past it.
 *
 * Presses are at least `pressGapMs` apart. Each new stop is looked at again once that time has
 * passed since its press, before `onStop`: when a script moved focus back to a stop already
 * visited (a blur handler that refocuses its element a moment later), that stop is added to
 * `sequence` and the walk ends as a `cycle`, because Tab can't get past it. Focus changes while
 * `onStop` runs are not read this way: the engine's own blur and refocus cause them.
 *
 * With `afterCycle`, the first loop doesn't end the walk: once the callback has looked at it, the
 * walk moves past it by script and goes on pressing Tab (`WalkResult.resumed`).
 */
export async function walkFocus(page: Page, options: WalkOptions): Promise<WalkResult> {
  const key = options.key ?? 'Tab';
  const overlay = options.overlaySelector ?? null;
  await page.evaluate(installFocusLog);
  const fromTop = await page.evaluate(resetFocusToTop);
  const stops: WalkStop[] = [];
  const sequence: (string | null)[] = [];
  const seen = new Set<string>();
  let end: WalkEnd = 'max';
  // Every press, including those inside a frame or an element's own controls, is read one tick
  // later and sees focus that a script removed.
  const read: DescribeOptions = { overlay, settle: true, lastFocused: true };
  const gap = options.pressGapMs ?? MIN_PRESS_GAP_MS;
  let lastPress = 0;
  const settle = async () => {
    const wait = lastPress + gap - Date.now();
    if (wait > 0) await sleep(wait);
  };
  const pressAndRead = async (): Promise<ActiveInfo | null> => {
    await settle();
    await page.evaluate(clearFocusLog);
    lastPress = Date.now();
    await page.keyboard.press(key);
    return page.evaluate(describeActive, read);
  };
  let late: WalkResult['lateReturn'];
  let resumed: WalkResume | undefined;
  // Tab is circling: ask whether to go on past the loop, and move there. True when the walk goes on.
  const goOn = async (): Promise<boolean> => {
    if (resumed || !options.afterCycle) return false;
    const sofar: WalkResult = {
      stops: stops.slice(),
      sequence: sequence.slice(),
      end: 'cycle',
      fromTop,
      ...(late ? { lateReturn: late } : {}),
    };
    const target = await options.afterCycle(sofar);
    if (!target) return false;
    // Let focus code the loop left pending (a blur handler's timer) run before the move.
    await sleep(LATE_FOCUS_MS);
    if (!(await page.evaluate(startBefore, target).catch(() => false))) return false;
    resumed = { at: stops.length, sequenceAt: sequence.length, target };
    if (options.onResumed) await options.onResumed();
    return true;
  };

  for (let presses = 0; presses < options.maxStops; presses++) {
    let info = await pressAndRead();
    if (info?.frame && seen.has(info.selector)) {
      // Tab is moving inside the iframe; keep pressing until focus comes back out.
      let inside = 0;
      while (info?.frame && seen.has(info.selector) && inside < MAX_FRAME_PRESSES) {
        info = await pressAndRead();
        inside++;
      }
      if (inside >= MAX_FRAME_PRESSES) {
        end = 'frame';
        break;
      }
    }
    if (info && !info.frame && info.selector === sequence.at(-1)) {
      // Tab moved inside the element's own controls: a <video controls> or <audio controls> player,
      // or a date or time input, keeps the element focused while Tab steps through its parts (a
      // closed user-agent shadow root; the same goes for any element whose focus stays inside a
      // closed shadow root). Keep pressing until focus moves on. An element that keeps
      // focus past MAX_INNER_PRESSES is treated as a cycle below, as before.
      let inside = 0;
      while (
        info &&
        !info.frame &&
        info.selector === sequence.at(-1) &&
        inside < MAX_INNER_PRESSES
      ) {
        info = await pressAndRead();
        inside++;
      }
    }
    if (options.onPress) await options.onPress(info, presses);
    if (!info) {
      sequence.push(null);
      end = 'wrapped';
      break;
    }
    sequence.push(info.selector);
    if (seen.has(info.selector)) {
      if (await goOn()) continue;
      end = 'cycle';
      break;
    }
    seen.add(info.selector);
    const stop = toWalkStop(info, stops.length);
    stops.push(stop);
    // Give deferred focus code its moment, then look again: focus put back on an earlier stop
    // means Tab can't get past it.
    await settle();
    const now = info.frame || info.dropped ? undefined : await page.evaluate(focusedSelector);
    const back = lateReturn(info, now, seen);
    if (back) {
      sequence.push(back);
      late ??= { from: info.selector, to: back };
      // The stop lost focus before it could be looked at: no `onStop`.
      if (await goOn()) continue;
      end = 'cycle';
      break;
    }
    if (options.onStop && !stop.dropped) await options.onStop(stop);
  }
  return {
    stops,
    sequence,
    end,
    fromTop,
    ...(late ? { lateReturn: late } : {}),
    ...(resumed ? { resumed } : {}),
  };
}

/**
 * The element to go on from after a Tab loop: the first element of `order` (the tabbable elements
 * in document order, `tabbableOrder`) after the last loop member, that the walk hasn't `seen`.
 * Null when no member is in `order` (a frame's or a shadow root's element) or nothing is left
 * after the loop. Pure; exported for tests.
 */
export function nextAfterLoop(
  order: readonly string[],
  members: readonly string[],
  seen: ReadonlySet<string>,
): string | null {
  const inLoop = new Set(members);
  let last = -1;
  order.forEach((s, i) => {
    if (inLoop.has(s)) last = i;
  });
  if (last < 0) return null;
  return order.slice(last + 1).find((s) => !seen.has(s)) ?? null;
}

/**
 * The walk's stops as runs of real Tab presses: one run, or two when the walk went on past a loop
 * (`WalkResult.resumed`). Checks that compare a stop with the one before it (focus order,
 * invisible runs) read each run alone, so the scripted move is never taken for a Tab press.
 * Pure; exported for tests.
 */
export function walkSegments<T>(
  stops: readonly T[],
  resumed?: Pick<WalkResume, 'at'> | null,
): T[][] {
  if (!resumed) return [stops.slice()];
  return [stops.slice(0, resumed.at), stops.slice(resumed.at)];
}

/**
 * The walk as Tab alone made it from the top: up to the loop when it went on past one, ending
 * `cycle`. For checks about what Tab reaches from the top of the page (skip links). Pure;
 * exported for tests.
 */
export function beforeResume(walk: WalkResult): WalkResult {
  if (!walk.resumed) return walk;
  const { resumed, ...rest } = walk;
  return {
    ...rest,
    stops: walk.stops.slice(0, resumed.at),
    sequence: walk.sequence.slice(0, resumed.sequenceAt),
    end: 'cycle',
  };
}

/**
 * The stop a script moved focus back to after the walk read a press, or null. `last` is the stop
 * that read found, `before` what has focus once the press gap has passed. Only a move back to a
 * stop already `seen` counts; frames (focus inside them isn't seen from the top document) and
 * dropped stops (focus was already gone) are left out. Pure; exported for tests.
 */
export function lateReturn(
  last: Pick<ActiveInfo, 'selector' | 'frame' | 'dropped'> | null,
  before: string | null | undefined,
  seen: ReadonlySet<string>,
): string | null {
  if (!last || last.frame || last.dropped || typeof before !== 'string') return null;
  return before !== last.selector && seen.has(before) ? before : null;
}

const ESCAPE_READ: DescribeOptions = { overlay: null, settle: true, lastFocused: true };
const LATE_READ: DescribeOptions = { overlay: null, lastFocused: true };

/**
 * Presses `key` until `presses` presses have been counted, and reports whether focus ever left
 * `members` (including leaving the document). Every press counts except a repeat: a press that
 * leaves focus on the same element as the one before (a media player or date input stepping
 * through its built-in controls) is skipped, for up to `MAX_INNER_PRESSES` repeats in a row per
 * element. The first press always counts (nothing came before it), and repeats past the limit
 * count as usual.
 *
 * Presses are at least `gap` ms apart, as in the walk. A press that seems to leave is read again
 * after `lateMs`: focus that a script put back inside (a blur handler that refocuses its element
 * a moment later) is not a way out, and the press counts. When the press took focus out of the
 * document, only the element the press started from taking focus back counts as inside. A member
 * that loses focus as Tab reaches it (F55) still holds the place Tab continues from, so it counts
 * as inside, read from the focus log the walk installed.
 */
export async function escapesSet(
  page: Page,
  members: ReadonlySet<string>,
  key: 'Tab' | 'Shift+Tab',
  presses: number,
  { lateMs = LATE_FOCUS_MS, gap = MIN_PRESS_GAP_MS }: { lateMs?: number; gap?: number } = {},
): Promise<boolean> {
  let counted = 0;
  let inner = 0;
  let previous: string | null = null;
  let lastPress = 0;
  while (counted < presses) {
    const wait = lastPress + gap - Date.now();
    if (wait > 0) await sleep(wait);
    const from = await page.evaluate(clearFocusLog);
    lastPress = Date.now();
    await page.keyboard.press(key);
    let info = await page.evaluate(describeActive, ESCAPE_READ);
    let cameBack = false;
    if (!info || !members.has(info.selector)) {
      const leftDocument = !info;
      await sleep(lateMs);
      info = await page.evaluate(describeActive, LATE_READ);
      if (!info || !members.has(info.selector)) return true;
      // Once focus has left the document for the browser's own UI, a script focusing some other
      // element of the loop doesn't bring the keyboard back: the next key press goes to the
      // browser. Only an element that takes focus straight back holds it.
      if (leftDocument && typeof from === 'string' && info.selector !== from) return true;
      cameBack = true;
    }
    // Focus put back by a script is a press like any other, not a step inside built-in controls.
    if (info.selector === previous && !cameBack) {
      if (inner < MAX_INNER_PRESSES) {
        inner++;
        continue;
      }
    } else {
      inner = 0;
    }
    previous = info.selector;
    counted++;
  }
  return false;
}
