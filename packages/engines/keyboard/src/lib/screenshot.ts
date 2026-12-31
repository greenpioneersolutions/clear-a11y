import { ensureHelpers, padRect, type Page } from '@clear-a11y/browser';
import type { Rect } from '@clear-a11y/core';
import { detectFocusIndicatorContrast } from '../rules/focus-indicator-contrast.js';
import { classifyFocusIndicator, type FocusIndicator } from '../rules/focus-not-visible.js';
import { intersect, MIN_UNMASKED, sameRect, type CompositeMove } from './composite.js';
import { copyRegion, cropImage } from './focus-evidence.js';
import { takeMaskedFocusCrop, type FocusPlace, type MaskedFocusCropper } from './masked-focus.js';
import {
  activeExpanded,
  blurActive,
  clientRectOf,
  compositeActive,
  focusedSelector,
  forcedColorsActive,
  hasFocus,
  installStableStyles,
  nextFrames,
  refocus,
} from './page-scripts.js';
import {
  focusChange,
  isOnlyShift,
  ringContrast,
  type FocusChange,
  type RingContrast,
} from './pixels.js';
import { decodePng, encodePng, type RgbaImage } from './png.js';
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
  /**
   * Both crops, kept only when the indicator isn't `visible`, so a finding can show them side by
   * side with the pixels that changed (#192 item 3).
   */
  crops?: { unfocused: RgbaImage; focused: RgbaImage };
  /**
   * The changed pixels measured against the colors next to them (`ringContrast`), for a Tab stop
   * whose crop changed, unless the browser draws the ring or focus is in an iframe.
   */
  ring?: RingContrast;
  /** The ring has under 3:1 against both adjacent colors (keyboard/focus-indicator-contrast). */
  ringLow?: boolean;
  /**
   * On a masked flow step: a capture of `clip` taken with the step's mask after the measurement,
   * while the stop still had focus at the same place (`takeMaskedFocusCrop`). The only image a
   * finding may store there; the measured crops above were taken without the mask.
   */
  maskedPng?: Buffer;
}

/** Keeps both crops on a measure that may become a finding. */
const withCrops = <T extends FocusMeasure>(m: T, unfocused: RgbaImage, focused: RgbaImage): T =>
  m.indicator === 'visible' && !m.ringLow ? m : { ...m, crops: { unfocused, focused } };

/**
 * The ring measurement for a Tab stop's crops (keyboard/focus-indicator-contrast), or nothing
 * when the browser draws the ring (its colors are exempt) or focus is in an iframe.
 */
function measureRing(
  stop: WalkStop,
  clip: Rect,
  unfocused: RgbaImage,
  focused: RgbaImage,
): Pick<FocusMeasure, 'ring' | 'ringLow'> {
  if (stop.outlineAuto || stop.frame) return {};
  const box = {
    x: stop.client.x - clip.x,
    y: stop.client.y - clip.y,
    width: stop.client.width,
    height: stop.client.height,
  };
  const ring = ringContrast(unfocused, focused, box);
  const ringLow = detectFocusIndicatorContrast({
    ring,
    shortSide: Math.min(stop.client.width, stop.client.height),
    outlineAuto: false,
    inFrame: false,
    onlyShift: false, // shift-only crops are never measured here
  });
  return { ring, ...(ringLow ? { ringLow } : {}) };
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
 *
 * On a masked flow step (`cropper`, ADR 0035 Amendment 4) the measurement is the same, from
 * captures without the mask that are never saved; a measure that may become a finding also gets
 * `maskedPng`, a separate masked capture of the same clip (`takeMaskedFocusCrop`).
 */
export async function measureFocusIndicator(
  page: Page,
  stop: WalkStop,
  pad: number,
  cropper?: MaskedFocusCropper,
): Promise<FocusMeasure | null> {
  const viewport = page.viewportSize();
  if (!viewport) return null;
  const view = invisibleFocusStop(stop, viewport);
  if (view.kind === 'hidden') {
    return withMaskedCrop(page, stop, cropper, (place) =>
      measureHiddenStop(page, stop, view.reason, viewport, place),
    );
  }
  if (view.kind !== 'measurable') return null;
  const clip = clipAround(stop.client, pad, viewport);
  if (!clip) return null;
  return withMaskedCrop(page, stop, cropper, (place) =>
    measureVisibleStop(page, stop, clip, place),
  );
}

/**
 * Runs `measure`, and on a masked flow step (`cropper`) adds the masked crop to a measure that may
 * become a finding (its crops were kept, or the stop is hidden): `place` reads where the stop is
 * right before its focused crop is taken, and the masked crop is taken only while it is still
 * there. Off masked steps it is `measure` alone, with no extra reads.
 */
async function withMaskedCrop(
  page: Page,
  stop: WalkStop,
  cropper: MaskedFocusCropper | undefined,
  measure: (place?: () => Promise<void>) => Promise<FocusMeasure | null>,
): Promise<FocusMeasure | null> {
  // Focus inside an iframe gets no masked crop: the frame is masked whole, and the place check
  // can't see focus inside it.
  if (!cropper || stop.frame) return measure();
  const seen: { before?: FocusPlace } = {};
  const m = await measure(async () => {
    seen.before = await cropper.place(page, stop.selector);
  });
  const before = seen.before;
  if (!m || !before || (!m.crops && m.indicator !== 'hidden')) return m;
  const maskedPng = await takeMaskedFocusCrop(page, stop.selector, before, m.clip, cropper);
  return maskedPng ? { ...m, maskedPng } : m;
}

/** `measureFocusIndicator` for a stop that can be seen: its padded box, then the viewport. */
async function measureVisibleStop(
  page: Page,
  stop: WalkStop,
  clip: Rect,
  place?: () => Promise<void>,
): Promise<FocusMeasure | null> {
  return withUnfocused(page, stop, clip, place, async (focused, unfocused) => {
    const change = focusChange(unfocused.image, focused.image);
    const shortSide = Math.min(stop.client.width, stop.client.height);
    const plain = classifyFocusIndicator(change, shortSide);
    if (plain === 'visible' && isOnlyShift(unfocused.image, focused.image)) {
      const indicator = classifyFocusIndicator(change, shortSide, true);
      return withCrops(
        { indicator, change, focusedPng: focused.png, clip, onlyShift: true },
        unfocused.image,
        focused.image,
      );
    }
    if (plain !== 'none') {
      const ring = measureRing(stop, clip, unfocused.image, focused.image);
      return withCrops(
        { indicator: plain, change, focusedPng: focused.png, clip, ...ring },
        unfocused.image,
        focused.image,
      );
    }

    const unfocusedFull = await shoot(page);
    await page.evaluate(refocus, stop.selector);
    await page.evaluate(nextFrames);
    const focusedFull = await shoot(page);
    const whole = focusChange(unfocusedFull.image, focusedFull.image);
    const viewportChanged = whole.changed;
    return withCrops(
      {
        indicator: classifyFocusIndicator(whole, shortSide),
        change,
        viewportChanged,
        focusedPng: focused.png,
        clip,
      },
      unfocused.image,
      focused.image,
    );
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
  place?: () => Promise<void>,
): Promise<FocusMeasure | null> {
  const clip = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  return withUnfocused(page, stop, undefined, place, async (focused, unfocused) => {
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
 * `place` runs right before the focused shot (a masked flow step records where the stop is).
 */
async function withUnfocused(
  page: Page,
  stop: WalkStop,
  clip: Rect | undefined,
  place: (() => Promise<void>) | undefined,
  compare: (focused: Shot, unfocused: Shot) => Promise<FocusMeasure | null>,
): Promise<FocusMeasure | null> {
  await page.evaluate(nextFrames);
  if (!(await page.evaluate(hasFocus, stop.selector))) return null;
  await place?.();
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

/** What measuring a stop again with forced colors emulated gave. */
export type ForcedColorsResult =
  /** The measurement, made with `forced-colors: active` emulated. */
  | { kind: 'measured'; m: FocusMeasure }
  /** Not measured: the stop couldn't be (see `measureFocusIndicator`), or the page already
   * renders in forced colors mode, so the normal measurement covered it. */
  | { kind: 'skipped' }
  /** The browser didn't apply the emulation: the check can't run on this page. */
  | { kind: 'unsupported' };

/**
 * Measures a focused stop's indicator again with `forced-colors: active` emulated (#192,
 * keyboard/focus-not-visible-forced-colors), the way a Windows contrast theme renders the page:
 * box shadows are dropped and author colors are replaced with system colors. Same measurement as
 * `measureFocusIndicator` (the crop, then the whole viewport when the crop shows nothing). The
 * emulation is switched off again afterwards, and the stop is left focused.
 */
export async function measureForcedColors(
  page: Page,
  stop: WalkStop,
  pad: number,
  cropper?: MaskedFocusCropper,
): Promise<ForcedColorsResult> {
  if (await page.evaluate(forcedColorsActive)) return { kind: 'skipped' };
  try {
    try {
      await page.emulateMedia({ forcedColors: 'active' });
    } catch {
      return { kind: 'unsupported' };
    }
    if (!(await page.evaluate(forcedColorsActive))) return { kind: 'unsupported' };
    // A masked crop is taken inside, while the emulation is still on, so it shows what was measured.
    const m = await measureFocusIndicator(page, stop, pad, cropper);
    return m ? { kind: 'measured', m } : { kind: 'skipped' };
  } finally {
    await page.emulateMedia({ forcedColors: null }).catch(() => undefined);
    await page.evaluate(nextFrames).catch(() => undefined);
  }
}

/** What arrow-key focus inside a composite widget showed (#192). */
export interface CompositeMeasure extends FocusMeasure {
  /** The item an arrow key moved focus (or `aria-activedescendant`) to. */
  target: string;
  /** Its `aria-label` or text, or ''. */
  targetName: string;
  move: CompositeMove;
  /** The item the next arrow key moved to, whose box was left out of the comparison. */
  next: string;
}

/**
 * Presses `move.key` twice inside a composite widget whose stop has focus, and compares the item
 * the first press moved to (focused, or named by `aria-activedescendant`) in two shots: right
 * after the first press (it should look focused) and after the second (focus moved on to the next
 * item, so it should not). The next item's padded box is left out of the comparison, so its own
 * ring next to the first item doesn't count as a change. Then presses `move.back` twice and puts
 * focus back on the stop, so the walk carries on from where it was. A closed popup the presses
 * opened (a combobox) is closed again with Escape.
 *
 * Null when the presses didn't move anything, the item moved or scrolled between the shots, or
 * the next item's box covers most of the crop.
 */
export async function measureCompositeMove(
  page: Page,
  stop: WalkStop,
  move: CompositeMove,
  pad: number,
): Promise<CompositeMeasure | null> {
  const viewport = page.viewportSize();
  if (!viewport) return null;
  const expandedBefore = await page.evaluate(activeExpanded);
  let presses = 0;
  const press = async (key: string) => {
    await page.keyboard.press(key);
    await page.evaluate(nextFrames);
  };
  try {
    await press(move.key);
    presses++;
    const first = await page.evaluate(compositeActive);
    if (!first || first.selector === stop.selector) return null;
    const clip = clipAround(first.client, pad, viewport);
    if (!clip) return null;
    const focused = await shoot(page);
    await press(move.key);
    presses++;
    const second = await page.evaluate(compositeActive);
    if (!second || second.selector === first.selector) return null;
    const unfocused = await shoot(page);
    const again = await page.evaluate(clientRectOf, first.selector);
    if (!again || !sameRect(again, first.client)) return null;

    const before = cropImage(unfocused.image, clip);
    const after = cropImage(focused.image, clip);
    if (!before || !after || before.width !== after.width || before.height !== after.height) {
      return null;
    }
    // The next item's padded box, in crop coordinates, is left out.
    const nextBox = intersect(padRect(second.client, pad, viewport), clip);
    const masked = nextBox
      ? copyRegion(before, after, {
          x: nextBox.x - clip.x,
          y: nextBox.y - clip.y,
          width: nextBox.width,
          height: nextBox.height,
        })
      : { image: after, masked: 0 };
    if (masked.masked > after.width * after.height * (1 - MIN_UNMASKED)) return null;
    const change = focusChange(before, masked.image);
    const shortSide = Math.min(first.client.width, first.client.height);
    const plain = classifyFocusIndicator(change, shortSide);
    const onlyShift = plain === 'visible' && isOnlyShift(before, masked.image);
    const indicator = onlyShift ? classifyFocusIndicator(change, shortSide, true) : plain;
    const measure: CompositeMeasure = {
      indicator,
      change,
      focusedPng: encodePng(after),
      clip,
      target: first.selector,
      targetName: first.name,
      next: second.selector,
      move,
      ...(onlyShift ? { onlyShift: true } : {}),
    };
    return withCrops(measure, before, masked.image);
  } finally {
    for (; presses > 0; presses--) await press(move.back).catch(() => undefined);
    if (expandedBefore !== 'true' && (await page.evaluate(activeExpanded)) === 'true') {
      await press('Escape').catch(() => undefined);
    }
    if (!(await page.evaluate(hasFocus, stop.selector))) {
      await page.evaluate(refocus, stop.selector);
    }
    await page.evaluate(nextFrames);
  }
}
