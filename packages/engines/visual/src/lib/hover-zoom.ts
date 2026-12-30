import type { Box } from './geometry.js';
import { zoomLayouts } from './resize.js';

/**
 * Pure geometry behind the zoomed 1.4.13 check (#211 lead 2, `visual/hover-content-off-screen`):
 * which zoomed layouts the hover content is opened in again, and how much of it falls outside the
 * viewport there. The browser half is `checkZoomedHover` in `hover.ts`.
 */

export interface ViewportSize {
  width: number;
  height: number;
}

/** A layout the hover content is opened in again. */
export interface HoverZoomLayout {
  /** `zoom`: 200% browser zoom of a window; `reflow`: the 320 × 256 reflow viewport. */
  kind: 'zoom' | 'reflow';
  width: number;
  height: number;
  /** The window this is the 200% zoom layout of (`zoom` only). */
  window?: ViewportSize;
  /**
   * The extra layout, opened last and only for triggers whose content fit in the layouts before
   * it: content cut off there is already reported, and the time goes to content that wasn't.
   */
  extra?: boolean;
}

/**
 * The layouts to open hover content in again (pure), in the order they are opened:
 *
 * 1. the first 200% zoom layout that text resize uses (`zoomLayouts`: half the scan viewport,
 *    640 × 400 from 1280 × 800; scan viewports under 1024 px wide get none);
 * 2. the reflow viewport that 1.4.10 uses (320 × 256, 400% zoom of a 1280 px window);
 * 3. the second zoom layout text resize uses, 512 × 320 (200% zoom of a 1024 × 640 window, or
 *    250% of 1280 × 800), when it lies between the two. Content placed for wide layouts can stop
 *    fitting there and still fit at 320 px, where a page's narrow-screen styles take over. It
 *    comes last, as an `extra` layout, so a short time budget drops it first.
 *
 * A layout at least as wide as the scan viewport is left out: it shows nothing new.
 */
export function hoverZoomLayouts(viewport: ViewportSize, reflow: ViewportSize): HoverZoomLayout[] {
  const out: HoverZoomLayout[] = [];
  const [zoom, small] = zoomLayouts(viewport);
  if (zoom && zoom.width > reflow.width) {
    out.push({ kind: 'zoom', width: zoom.width, height: zoom.height, window: zoom.window });
  }
  if (reflow.width < viewport.width) {
    out.push({ kind: 'reflow', width: reflow.width, height: reflow.height });
  }
  if (small && small.width > reflow.width && small.width < viewport.width) {
    out.push({
      kind: 'zoom',
      width: small.width,
      height: small.height,
      window: small.window,
      extra: true,
    });
  }
  return out;
}

/**
 * Pure: the triggers to open in `layout`: all of them, or for the `extra` layout only those whose
 * content wasn't already found cut off in an earlier layout (`cut`).
 */
export function triggersForLayout<T>(
  layout: HoverZoomLayout,
  triggers: readonly T[],
  cut: (t: T) => boolean,
): T[] {
  return layout.extra ? triggers.filter((t) => !cut(t)) : [...triggers];
}

/** How much of the content's ink lies outside the viewport along the axis lines run in. */
export interface OffScreenPart {
  /** CSS px before the viewport's start edge (left, in horizontal writing). */
  before: number;
  /** CSS px past the viewport's end edge (right, in horizontal writing). */
  after: number;
  /** CSS px of the content outside the viewport (`before + after`, at most `size`). */
  hidden: number;
  /** The content's size along the axis. */
  size: number;
  /** The viewport's size along the axis. */
  span: number;
  /** The content is wider (taller, in vertical writing) than the viewport. */
  larger: boolean;
}

/** Fractional layout can leave a content box a pixel past the edge; that hides nothing. */
const EDGE_TOLERANCE_PX = 1;

/**
 * Pure: how much of `ink` (the content's text, images and controls, in viewport coordinates)
 * falls outside the viewport along `axis`. Only the axis lines run in counts: in horizontal
 * writing the page is meant to scroll down, so content below the fold can be scrolled to (1.4.10
 * asks for vertical scrolling only, at 320 CSS px wide), while content past the left or right edge
 * needs scrolling in a second direction, or can't be reached at all.
 */
export function offScreenPart(ink: Box, viewport: ViewportSize, axis: 'x' | 'y'): OffScreenPart {
  const start = axis === 'x' ? ink.x : ink.y;
  const size = axis === 'x' ? ink.width : ink.height;
  const span = axis === 'x' ? viewport.width : viewport.height;
  const before = Math.max(0, -start);
  const after = Math.max(0, start + size - span);
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    before: round(before),
    after: round(after),
    hidden: round(Math.min(size, before + after)),
    size: round(size),
    span,
    larger: size > span + EDGE_TOLERANCE_PX,
  };
}

/**
 * At least this much of the content off screen counts: about half a glyph of 16px text. Less is
 * an edge, a shadow or a pixel of rounding.
 */
export const MIN_HIDDEN_PX = 8;

/** Pure: does the content lose part of its ink past the viewport's edges? */
export function isCutOff(part: OffScreenPart): boolean {
  return part.hidden >= MIN_HIDDEN_PX;
}

/** The part of the viewport left to aim the pointer at must be at least this big each way. */
const MIN_AIM_PX = 4;

/**
 * Pure: the part of `box` inside the viewport, for aiming the pointer at content that runs past
 * an edge. Undefined when less than 4px of it is on screen each way.
 */
export function onScreenPart(box: Box, viewport: ViewportSize): Box | undefined {
  const x = Math.max(0, box.x);
  const y = Math.max(0, box.y);
  const r = Math.min(viewport.width, box.x + box.width);
  const b = Math.min(viewport.height, box.y + box.height);
  if (r - x < MIN_AIM_PX || b - y < MIN_AIM_PX) return undefined;
  return { x, y, width: r - x, height: b - y };
}

/** One zoomed measurement of a trigger's content, kept to pick what is reported. */
export interface ZoomedCut {
  kind: HoverZoomLayout['kind'];
  part: OffScreenPart;
}

/**
 * Pure: the measurement to report out of several layouts: the most severe tier first (`rank`, 0 is
 * the most severe), then the most content off screen, then the first layout.
 */
export function pickZoomedCut<T extends ZoomedCut>(cuts: readonly T[], rank: (c: T) => number) {
  let best: T | undefined;
  for (const c of cuts) {
    if (
      !best ||
      rank(c) < rank(best) ||
      (rank(c) === rank(best) && c.part.hidden > best.part.hidden)
    ) {
      best = c;
    }
  }
  return best;
}
