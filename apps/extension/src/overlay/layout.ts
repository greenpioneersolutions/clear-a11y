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
