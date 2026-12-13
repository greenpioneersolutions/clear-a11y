import type { Page } from '@clear-a11y/browser';
import type { FocusStop } from '@clear-a11y/core';
import {
  describeActive,
  installFocusLog,
  resetFocusToTop,
  type ActiveInfo,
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
  /** A stop repeated: Tab is circling. */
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
}

/** Most Tab presses spent inside one iframe before giving up on it. */
const MAX_FRAME_PRESSES = 50;
/** Most extra Tab presses spent inside one element's own controls (a media player, a date input) before calling it a cycle. */
const MAX_INNER_PRESSES = 20;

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

/**
 * Walks the Tab order with real key presses, from the top of the document, until focus leaves
 * the document, a stop repeats, or `maxStops` is reached. Never predicts the order from
 * tabindex or DOM order: shadow DOM, inert, iframes and CSS all change it.
 *
 * Each press is read one tick later (after one macrotask). When a script removed focus from the
 * element Tab reached (failure F55), that element is recorded as a `dropped` stop and the walk
 * goes on: the browser keeps its place in the Tab order, so the next Tab moves past it.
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

  for (let presses = 0; presses < options.maxStops; presses++) {
    await page.keyboard.press(key);
    let info = await page.evaluate(describeActive, { overlay, settle: true, lastFocused: true });
    // The logged element is the stop focus was on before this press: the page never saw the Tab
    // keydown (focus was inside a frame), so the log wasn't cleared. Nothing new got focus.
    if (info?.dropped && info.selector === sequence.at(-1)) info = null;
    if (info?.frame && seen.has(info.selector)) {
      // Tab is moving inside the iframe; keep pressing until focus comes back out.
      let inside = 0;
      while (info?.frame && seen.has(info.selector) && inside < MAX_FRAME_PRESSES) {
        await page.keyboard.press(key);
        info = await page.evaluate(describeActive, overlay);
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
        await page.keyboard.press(key);
        info = await page.evaluate(describeActive, overlay);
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
      end = 'cycle';
      break;
    }
    seen.add(info.selector);
    const stop = toWalkStop(info, stops.length);
    stops.push(stop);
    if (options.onStop && !stop.dropped) await options.onStop(stop);
  }
  return { stops, sequence, end, fromTop };
}

/**
 * Presses `key` until `presses` presses have been counted, and reports whether focus ever left
 * `members` (including leaving the document). Every press counts except a repeat: a press that
 * leaves focus on the same element as the one before (a media player or date input stepping
 * through its built-in controls) is skipped, for up to `MAX_INNER_PRESSES` repeats in a row per
 * element. The first press always counts (nothing came before it), and repeats past the limit
 * count as usual.
 */
export async function escapesSet(
  page: Page,
  members: ReadonlySet<string>,
  key: 'Tab' | 'Shift+Tab',
  presses: number,
): Promise<boolean> {
  let counted = 0;
  let inner = 0;
  let previous: string | null = null;
  while (counted < presses) {
    await page.keyboard.press(key);
    const info = await page.evaluate(describeActive, null);
    if (!info || !members.has(info.selector)) return true;
    if (info.selector === previous) {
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
