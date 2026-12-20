import { ensureHelpers, padRect, type Page } from '@clear-a11y/browser';
import type { Rect } from '@clear-a11y/core';
import { classifyFocusIndicator, type FocusIndicator } from '../rules/focus-not-visible.js';
import {
  blurActive,
  focusedSelector,
  hasFocus,
  installStableStyles,
  nextFrames,
  refocus,
} from './page-scripts.js';
import { focusChange, isOnlyShift, type FocusChange } from './pixels.js';
import { decodePng, type RgbaImage } from './png.js';
import {
  invisibleFocusStop,
  MIN_PRESS_GAP_MS,
  type HiddenReason,
  type WalkStop,
} from './walker.js';

/** Installs helpers and stable styles, parks the mouse and waits for web fonts. Idempotent. */
export async function preparePage(page: Page): Promise<void> {
  await ensureHelpers(page);
  await page.evaluate(installStableStyles);
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    await document.fonts?.ready;
  });
}

/** Viewport-relative clip around a viewport rect, or null when it is off screen. */
export function clipAround(
  client: Rect,
  pad: number,
  viewport: { width: number; height: number },
): Rect | null {
  const right = client.x + client.width;
  const bottom = client.y + client.height;
  if (right <= 0 || bottom <= 0 || client.x >= viewport.width || client.y >= viewport.height) {
    return null;
  }
  return padRect(client, pad, viewport);
}

interface Shot {
  png: Buffer;
  image: RgbaImage;
}

async function shoot(page: Page, clip?: Rect): Promise<Shot> {
  const png = await page.screenshot({
    ...(clip ? { clip } : {}),
    animations: 'disabled',
    caret: 'hide',
    scale: 'css',
  });
  return { png, image: decodePng(png) };
}

export interface FocusMeasure {
  indicator: FocusIndicator;
  change: FocusChange;
  /** Pixels that changed anywhere in the viewport, measured only when the crop showed nothing. */
  viewportChanged?: number;
  /** PNG of the focused crop (the whole viewport for a hidden stop), for evidence. */
  focusedPng: Buffer;
  clip: Rect;
  /** Set when the indicator is `hidden`: why nobody can see the element while it has focus. */
  hidden?: HiddenReason;
  /** The crop changed, but only because content moved by a pixel or two (`isOnlyShift`). */
  onlyShift?: boolean;
}

/**
 * Compares the element's padded box while focused (reached with Tab) and after blur.
 * When the crop shows no change at all, the whole viewport is compared as well, so focus styles
 * drawn on a distant container are not missed. A change that only moves content by a pixel or
 * two is `weak`, not `visible` (`isOnlyShift`). Leaves the element focused again.
 *
 * A stop nobody can see while it has focus (clipped, off screen, transparent or without a size;
 * `invisibleFocusStop`) is measured on the whole viewport instead: when nothing at all changes,
 * it is `hidden`. When something changes (a styled label next to a visually hidden checkbox, a
 * ring on a container), focus is shown somewhere and the stop is left alone (null).
 *
 * Returns null when the element can't be measured: too small or a focus guard, it refuses to
 * blur, it no longer has focus when the focused crop is taken (a script moved focus away; focus
 * is left where the page put it, so the walk sees the move), or it has focus again when the
 * unfocused crop is taken (a blur handler put focus back a moment later).
 */
export async function measureFocusIndicator(
  page: Page,
  stop: WalkStop,
  pad: number,
): Promise<FocusMeasure | null> {
  const viewport = page.viewportSize();
  if (!viewport) return null;
  const view = invisibleFocusStop(stop, viewport);
  if (view.kind === 'hidden') return measureHiddenStop(page, stop, view.reason, viewport);
  if (view.kind !== 'measurable') return null;
  const clip = clipAround(stop.client, pad, viewport);
  if (!clip) return null;
  return withUnfocused(page, stop, clip, async (focused, unfocused) => {
    const change = focusChange(unfocused.image, focused.image);
    const shortSide = Math.min(stop.client.width, stop.client.height);
    const plain = classifyFocusIndicator(change, shortSide);
    if (plain === 'visible' && isOnlyShift(unfocused.image, focused.image)) {
      const indicator = classifyFocusIndicator(change, shortSide, true);
      return { indicator, change, focusedPng: focused.png, clip, onlyShift: true };
    }
    if (plain !== 'none') return { indicator: plain, change, focusedPng: focused.png, clip };

    const unfocusedFull = await shoot(page);
    await page.evaluate(refocus, stop.selector);
    await page.evaluate(nextFrames);
    const focusedFull = await shoot(page);
    const whole = focusChange(unfocusedFull.image, focusedFull.image);
    const viewportChanged = whole.changed;
    return {
      indicator: classifyFocusIndicator(whole, shortSide),
      change,
      viewportChanged,
      focusedPng: focused.png,
      clip,
    };
  });
}

/**
 * A stop nobody can see while it has focus: compares the whole viewport focused and unfocused.
 * `hidden` only when no pixel changed anywhere.
 */
async function measureHiddenStop(
  page: Page,
  stop: WalkStop,
  reason: HiddenReason,
  viewport: { width: number; height: number },
): Promise<FocusMeasure | null> {
  const clip = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  return withUnfocused(page, stop, undefined, async (focused, unfocused) => {
    const change = focusChange(unfocused.image, focused.image);
    if (change.changed > 0) return null;
    return {
      indicator: 'hidden',
      hidden: reason,
      change,
      viewportChanged: 0,
      focusedPng: focused.png,
      clip,
    };
  });
}

/**
 * Takes the `clip` (whole viewport when undefined) while the stop has focus, blurs it, takes it
 * again and hands both to `compare`. Always refocuses the stop afterwards. Null when the stop
 * lost focus before the first shot, refuses to blur, or takes focus back during the second.
 */
async function withUnfocused(
  page: Page,
  stop: WalkStop,
  clip: Rect | undefined,
  compare: (focused: Shot, unfocused: Shot) => Promise<FocusMeasure | null>,
): Promise<FocusMeasure | null> {
  await page.evaluate(nextFrames);
  if (!(await page.evaluate(hasFocus, stop.selector))) return null;
  const focused = await shoot(page, clip);
  const blurred = await page.evaluate(blurActive, stop.selector);
  if (!blurred) return null; // it grabs focus back on blur; can't see the unfocused state
  // Set when the page moved focus to another element because of the blur: its deferred focus code
  // may still be running when the stop is focused again, so that gets a moment to settle.
  let moved = false;
  try {
    await page.evaluate(nextFrames);
    const unfocused = await shoot(page, clip);
    const after = await page.evaluate(focusedSelector);
    // A blur handler put focus back while the crop was taken: it shows the focused state again.
    if (after === stop.selector) return null;
    moved = after !== null;
    return await compare(focused, unfocused);
  } finally {
    await page.evaluate(refocus, stop.selector);
    if (moved) {
      // Timers the page started on blur or on the refocus must not move focus during the next
      // Tab press of the walk.
      await new Promise((resolve) => setTimeout(resolve, MIN_PRESS_GAP_MS));
      await page.evaluate(refocus, stop.selector);
    }
  }
}
