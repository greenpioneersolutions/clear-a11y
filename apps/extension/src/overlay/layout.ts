import type { FocusStop } from '@clear-a11y/core';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface PathStop {
  index: number;
  box: Box;
  backward: boolean;
  label: string;
}
export interface PathSegment {
  from: { x: number; y: number };
  to: { x: number; y: number };
  backward: boolean;
}

const centre = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/**
 * Lay out the numbered focus path. `resolve` returns the live document-coordinate box for a
 * selector; when it cannot, the stop's recorded rect is used. Stops with neither are skipped.
 */
export function layoutStops(
  stops: FocusStop[],
  resolve: (selector: string) => Box | undefined,
): { stops: PathStop[]; segments: PathSegment[]; missing: number } {
  const drawn: PathStop[] = [];
  let missing = 0;
  for (const stop of stops) {
    const box = resolve(stop.selector) ?? stop.rect;
    if (!box) {
      missing += 1;
      continue;
    }
    drawn.push({
      index: stop.index,
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
      backward: stop.backward === true,
      label: String(stop.index + 1),
    });
  }
  const segments: PathSegment[] = [];
  for (let i = 1; i < drawn.length; i += 1) {
    const prev = drawn[i - 1] as PathStop;
    const next = drawn[i] as PathStop;
    segments.push({ from: centre(prev.box), to: centre(next.box), backward: next.backward });
  }
  return { stops: drawn, segments, missing };
}

/** Top-left corner of the badge for a box, never off the top or left of the document. */
export function badgePosition(box: Box): { x: number; y: number } {
  return { x: Math.max(0, box.x), y: Math.max(0, box.y) };
}

/**
 * X of a badge of `badgeWidth` kept inside a `docWidth`-wide document: moved left (right-aligned to the
 * edge) when it would cross the right edge, never off the left.
 */
export function clampBadgeX(x: number, badgeWidth: number, docWidth: number): number {
  const max = Math.max(0, docWidth - badgeWidth);
  return Math.min(Math.max(0, x), max);
}

/** Y of a badge of `badgeHeight` kept inside a `docHeight`-tall document. */
export function clampBadgeY(y: number, badgeHeight: number, docHeight: number): number {
  const max = Math.max(0, docHeight - badgeHeight);
  return Math.min(Math.max(0, y), max);
}

/** True when an element has a layout box: not display:none, not detached, not zero-sized. */
export function isRendered(rectCount: number, width: number, height: number): boolean {
  return rectCount > 0 && (width > 0 || height > 0);
}
