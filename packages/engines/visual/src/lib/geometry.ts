/** Axis-aligned box in CSS px. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const right = (b: Box): number => b.x + b.width;
export const bottom = (b: Box): number => b.y + b.height;
export const center = (b: Box): { x: number; y: number } => ({
  x: b.x + b.width / 2,
  y: b.y + b.height / 2,
});

/** Where on an element's bounding box a hover point is tried, after its middle, as fractions. */
const HOVER_FRACTIONS = [
  [0.25, 0.5],
  [0.75, 0.5],
  [0.5, 0.25],
  [0.5, 0.75],
] as const;

/**
 * Pure: the points to try, in order, for moving the pointer onto an element (viewport
 * coordinates): the middle of its bounding box, then the middle of its first line box, then four
 * more points across the bounding box. A link that wraps across lines has one line box per line,
 * and its bounding box spans them all: its middle, and the points around it, can fall between
 * the lines or on the text before and after the link, so only the first line box hits the link
 * itself. A first line box with no size is ignored. Points outside the viewport and repeats are
 * dropped; the caller keeps the first point where the element itself is hit.
 */
export function hoverPointCandidates(
  box: Box,
  firstLine: Box | undefined,
  viewport: { width: number; height: number },
): { x: number; y: number }[] {
  const points = [center(box)];
  if (firstLine && firstLine.width >= 1 && firstLine.height >= 1) points.push(center(firstLine));
  for (const [fx, fy] of HOVER_FRACTIONS) {
    points.push({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  }
  const seen = new Set<string>();
  return points.filter((p) => {
    const key = `${p.x},${p.y}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return p.x >= 0 && p.y >= 0 && p.x < viewport.width && p.y < viewport.height;
  });
}

/** Width and height of the intersection of two boxes (0 when they don't overlap). */
export function intersection(a: Box, b: Box): { width: number; height: number } {
  const width = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const height = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? { width, height } : { width: 0, height: 0 };
}

/**
 * True when two boxes overlap by more than `min` px in both directions. A small minimum ignores
 * anti-aliasing and the 1px touching of adjacent inline boxes.
 */
export function overlaps(a: Box, b: Box, min = 2): boolean {
  const i = intersection(a, b);
  return i.width > min && i.height > min;
}

/** Distance from a point to the nearest point of a box (0 when inside). */
export function distanceToBox(p: { x: number; y: number }, b: Box): number {
  const dx = Math.max(b.x - p.x, 0, p.x - right(b));
  const dy = Math.max(b.y - p.y, 0, p.y - bottom(b));
  return Math.hypot(dx, dy);
}

/** WCAG 2.5.8 minimum target size in CSS px. */
export const TARGET_MIN = 24;
/** Tolerance for sub-pixel layout (a 23.999px box is a 24px box). */
const EPS = 0.01;

export function isUndersized(b: Box, min = TARGET_MIN): boolean {
  return b.width < min - EPS || b.height < min - EPS;
}

/**
 * WCAG 2.5.8 spacing exception for one undersized target: a 24px-diameter circle centered on its
 * box must not intersect another target's box, nor the circle of another undersized target.
 * Circles that only touch (distance exactly 24px) do not intersect.
 * Returns the index in `others` of the first target the circle hits, or -1 when it hits none.
 */
export function spacingConflict(
  target: Box,
  others: readonly { box: Box; undersized: boolean }[],
  min = TARGET_MIN,
): number {
  const r = min / 2;
  const c = center(target);
  return others.findIndex((o) => {
    if (distanceToBox(c, o.box) < r - EPS) return true;
    if (!o.undersized) return false;
    const oc = center(o.box);
    return Math.hypot(c.x - oc.x, c.y - oc.y) < 2 * r - EPS;
  });
}

/** True when the target fails the WCAG 2.5.8 spacing test (see `spacingConflict`). */
export function failsSpacing(
  target: Box,
  others: readonly { box: Box; undersized: boolean }[],
  min = TARGET_MIN,
): boolean {
  return spacingConflict(target, others, min) >= 0;
}

/** Line boxes of one element's own text (or the box of an interactive control). */
export interface TextBox {
  /** Stable per-page element id (from the in-page probe). */
  id: number;
  selector: string;
  kind: 'text' | 'control';
  rects: Box[];
  /** Ids of this element's ancestors, so nested elements are never compared with each other. */
  ancestors: number[];
  /**
   * Id of the open popup this element is drawn in (a positioned listbox, menu, dialog, tooltip or
   * popover, or the element an expanded control opens), or undefined for page content.
   */
  layer?: number;
  /**
   * The box holds words drawn by CSS `::before`/`::after` content, on an element with no text in
   * the HTML (a label or badge made of generated content; #212 item 5).
   */
  generated?: true;
}

const pairKey = (a: number, b: number): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Share of a text line box's height that can overlap the next line without the letters touching.
 * A line box from `Range.getClientRects()` is the font's content area (ascent + descent, about
 * 1.1 to 1.2 times the font size), taller than its letters: there is room above the tallest
 * ascender. With a tight line height (`font: 12px/12px`) the boxes of stacked lines already
 * overlap a little, and that overlap grows with the text.
 */
export const LINE_BOX_SLACK = 0.25;

/**
 * Pure: true when the line boxes of two elements overlap enough for their letters to run into
 * each other: by more than `min` px across, and down by more than `min` px and more than
 * `LINE_BOX_SLACK` of the shorter box. Side-by-side text overlaps along the whole line height;
 * stacked lines whose boxes only share the empty band above the letters don't count.
 */
export function textBoxesOverlap(a: Box, b: Box, min = 2): boolean {
  const i = intersection(a, b);
  return i.width > min && i.height > Math.max(min, LINE_BOX_SLACK * Math.min(a.height, b.height));
}

/**
 * Pure: true when two boxes are drawn in different layers: an open popup and the page under it,
 * or two popups. A popup is meant to cover what is under it, so that is not text running into
 * text (the popup's own text is still compared with itself).
 */
export function inDifferentLayers(a: TextBox, b: TextBox): boolean {
  return (a.layer ?? 0) !== (b.layer ?? 0);
}

/**
 * Pairs of elements whose text overlaps other text or a control. Two controls are never compared
 * (they are not text), an element is never compared with its own ancestors or descendants, and
 * an open popup is never compared with the content it is drawn over.
 * Returns pair keys "idA|idB" with idA < idB.
 */
export function overlappingPairs(boxes: readonly TextBox[], min = 2): Set<string> {
  const items = boxes.flatMap((b) => b.rects.map((r) => ({ box: b, r })));
  items.sort((p, q) => p.r.x - q.r.x);
  const out = new Set<string>();
  for (const [i, p] of items.entries()) {
    for (let j = i + 1; j < items.length; j++) {
      const q = items[j];
      if (!q) break;
      if (q.r.x >= right(p.r) - min) break;
      if (p.box.id === q.box.id) continue;
      if (p.box.kind === 'control' && q.box.kind === 'control') continue;
      if (p.box.ancestors.includes(q.box.id) || q.box.ancestors.includes(p.box.id)) continue;
      if (inDifferentLayers(p.box, q.box)) continue;
      if (textBoxesOverlap(p.r, q.r, min)) out.add(pairKey(p.box.id, q.box.id));
    }
  }
  return out;
}

/** Overlapping pairs present after a change but not before, among elements present in both. */
export function newOverlaps(
  before: readonly TextBox[],
  after: readonly TextBox[],
  min = 2,
): { a: TextBox; b: TextBox }[] {
  const known = new Set(before.map((b) => b.id));
  const was = overlappingPairs(before, min);
  const byId = new Map(after.map((b) => [b.id, b]));
  const out: { a: TextBox; b: TextBox }[] = [];
  for (const key of overlappingPairs(after, min)) {
    if (was.has(key)) continue;
    const [x, y] = key.split('|').map(Number) as [number, number];
    const a = byId.get(x);
    const b = byId.get(y);
    if (a && b && known.has(x) && known.has(y)) out.push({ a, b });
  }
  return out;
}
