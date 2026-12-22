import { bottom, center, right, type Box } from './geometry.js';
import type { RgbaImage } from './pixels.js';

/**
 * Pure decisions behind the SC 1.4.13 checks (content on hover or focus), kept apart from the
 * browser so they unit-test without one. The browser half is `hover.ts`.
 */

export interface Point {
  x: number;
  y: number;
}

// --- Choosing triggers (#211 item 1) ------------------------------------------------------------

/** What `triggerGroups` needs of a trigger: the signature of the component it belongs to. */
export interface GroupedTrigger {
  /**
   * Same signature, same component: where the trigger was found, its tag, its classes and the
   * kind of content it points at (see `hoverCandidates` in the probe).
   */
  signature: string;
}

/**
 * Groups triggers by component (same signature), in the order each group first appears. Twenty
 * copies of one tooltip icon make one group, so they don't use up the slots meant for different
 * components.
 */
export function triggerGroups<T extends GroupedTrigger>(triggers: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const t of triggers) {
    const g = groups.get(t.signature);
    if (g) g.push(t);
    else groups.set(t.signature, [t]);
  }
  return [...groups.values()];
}

export interface TriggerPick<T> {
  /** The triggers to test, at most `max`: one per group first, then second members, and so on. */
  picked: T[];
  /** Triggers found. */
  found: number;
  /** Components (groups) found. */
  groups: number;
  /** Components none of whose triggers is tested: what the cap really left out. */
  groupsLeft: number;
}

/**
 * Picks at most `max` triggers round-robin over the groups, so the first slots cover as many
 * different components as there are, in the order they were found.
 */
export function pickTriggers<T extends GroupedTrigger>(
  triggers: readonly T[],
  max: number,
): TriggerPick<T> {
  const groups = triggerGroups(triggers);
  const picked: T[] = [];
  const longest = Math.max(0, ...groups.map((g) => g.length));
  for (let round = 0; round < longest && picked.length < max; round++) {
    for (const g of groups) {
      if (picked.length >= max) break;
      const t = g[round];
      if (t) picked.push(t);
    }
  }
  const covered = Math.min(groups.length, Math.max(0, max));
  return {
    picked,
    found: triggers.length,
    groups: groups.length,
    groupsLeft: groups.length - covered,
  };
}

// --- The pointer path (#211 item 4) -------------------------------------------------------------

/**
 * Space between two boxes in CSS px: 0 when they touch or overlap, else the shortest distance
 * between their edges.
 */
export function gapBetween(a: Box, b: Box): number {
  const dx = Math.max(0, b.x - right(a), a.x - right(b));
  const dy = Math.max(0, b.y - bottom(a), a.y - bottom(b));
  return Math.hypot(dx, dy);
}

/**
 * Up to this, two boxes count as touching: fractional layout can leave a sliver no person can
 * aim at. Hit tests along the path (`pathMisses` in the probe) still catch anything else there.
 */
const TOUCH_PX = 0.5;
/** The shared edge must be at least this wide for the path to run along it with room to spare. */
const MIN_SHARED_PX = 4;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

export interface PointerPath {
  /** Way points, starting where the pointer is; the pointer moves in straight lines between them. */
  points: Point[];
  /**
   * The whole path stays inside the trigger's box and the content's box: they touch (within half
   * a pixel) or overlap along an edge at least 4px wide. Only then can content that vanishes on the way be proven not
   * hoverable (F95) without guessing how a person would move.
   */
  inside: boolean;
  /** `gapBetween(trigger, content)`, rounded to 0.1px. */
  gap: number;
}

/**
 * Pure: how to move the pointer from `start` (on the trigger) onto the content.
 *
 * When the boxes touch or overlap along an edge, the path goes straight along one axis inside the
 * trigger to a point level with the shared edge, crosses into the content there, and ends at the
 * content's center: every point of it is in one box or the other. Otherwise (a gap, or boxes that
 * only meet at a corner) it heads for the nearest point of the content first, like a person, then
 * to its center, and `inside` is false.
 */
export function pointerPath(trigger: Box, content: Box, start: Point): PointerPath {
  const gap = Math.round(gapBetween(trigger, content) * 10) / 10;
  const end = center(content);
  const ox1 = Math.max(trigger.x, content.x);
  const ox2 = Math.min(right(trigger), right(content));
  const oy1 = Math.max(trigger.y, content.y);
  const oy2 = Math.min(bottom(trigger), bottom(content));
  const touching = gapBetween(trigger, content) <= TOUCH_PX;
  const dedupe = (pts: Point[]): Point[] =>
    pts.filter((p, i) => i === 0 || p.x !== pts[i - 1]?.x || p.y !== pts[i - 1]?.y);
  if (touching && ox2 - ox1 >= MIN_SHARED_PX) {
    // Above or below each other (or overlapping): cross the shared horizontal stretch.
    const x = clamp(start.x, ox1 + 1, ox2 - 1);
    return {
      points: dedupe([start, { x, y: start.y }, { x, y: end.y }, end]),
      inside: true,
      gap,
    };
  }
  if (touching && oy2 - oy1 >= MIN_SHARED_PX) {
    // Side by side: cross the shared vertical stretch.
    const y = clamp(start.y, oy1 + 1, oy2 - 1);
    return {
      points: dedupe([start, { x: start.x, y }, { x: end.x, y }, end]),
      inside: true,
      gap,
    };
  }
  const edge = {
    x: clamp(start.x, content.x + 1, right(content) - 1),
    y: clamp(start.y, content.y + 1, bottom(content) - 1),
  };
  return { points: dedupe([start, edge, end]), inside: false, gap };
}

/**
 * Pure: points every `spacing` px along a path (both ends included), for hit tests along the way.
 * At most `max` points, spread evenly.
 */
export function pathSamples(points: readonly Point[], spacing = 4, max = 200): Point[] {
  const out: Point[] = [];
  const first = points[0];
  if (!first) return out;
  out.push(first);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(len / spacing));
    for (let k = 1; k <= n; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
  }
  if (out.length <= max) return out;
  const step = (out.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => out[Math.round(i * step)] as Point);
}

/** Steps for `page.mouse.move` along one segment: about one every 6px, 1 to 20. */
export function segmentSteps(a: Point, b: Point): number {
  return clamp(Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 6), 1, 20);
}

// --- Covered content, confirmed on screen (#211 item 4) ----------------------------------------

/** Pixels whose color is this far from the area's main color in some channel count as ink. */
const INK_DELTA = 48;

/**
 * Pure: how much is drawn in `under` (a capture of the area with the hover content hidden), apart
 * from its main color and apart from `exclude` (the trigger, in the capture's pixels). Text and
 * controls show up as ink; an empty background has none.
 */
export function inkShare(under: RgbaImage, exclude?: Box): { ink: number; share: number } {
  const counts = new Map<number, number>();
  const inExclude = (x: number, y: number) =>
    !!exclude &&
    x >= exclude.x &&
    x < exclude.x + exclude.width &&
    y >= exclude.y &&
    y < exclude.y + exclude.height;
  let total = 0;
  for (let y = 0; y < under.height; y++) {
    for (let x = 0; x < under.width; x++) {
      if (inExclude(x, y)) continue;
      const o = (y * under.width + x) * 4;
      // 4-bit buckets per channel find the main (background) color cheaply.
      const key =
        ((under.data[o] ?? 0) >> 4) * 256 +
        ((under.data[o + 1] ?? 0) >> 4) * 16 +
        ((under.data[o + 2] ?? 0) >> 4);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      total++;
    }
  }
  if (!total) return { ink: 0, share: 0 };
  let mainKey = 0;
  let best = -1;
  for (const [k, n] of counts) {
    if (n > best) {
      best = n;
      mainKey = k;
    }
  }
  const main = [
    ((mainKey >> 8) << 4) + 8,
    (((mainKey >> 4) & 15) << 4) + 8,
    ((mainKey & 15) << 4) + 8,
  ];
  let ink = 0;
  for (let y = 0; y < under.height; y++) {
    for (let x = 0; x < under.width; x++) {
      if (inExclude(x, y)) continue;
      const o = (y * under.width + x) * 4;
      const d = Math.max(
        Math.abs((under.data[o] ?? 0) - (main[0] as number)),
        Math.abs((under.data[o + 1] ?? 0) - (main[1] as number)),
        Math.abs((under.data[o + 2] ?? 0) - (main[2] as number)),
      );
      if (d >= INK_DELTA) ink++;
    }
  }
  return { ink, share: ink / total };
}

/**
 * Pure: does the capture of the covered area show something there (text or a control)? At least
 * 12 ink pixels and 0.2% of the area: a few anti-aliased edge pixels are not content.
 */
export function coverConfirmed(under: RgbaImage, exclude?: Box): boolean {
  const { ink, share } = inkShare(under, exclude);
  return ink >= 12 && share >= 0.002;
}

// --- Modes (#211 item 2) -------------------------------------------------------------------------

/** How the content was opened: by resting the pointer on the trigger, or by moving focus to it. */
export type HoverMode = 'hover' | 'focus';
