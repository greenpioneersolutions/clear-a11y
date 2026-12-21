import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { Box } from '../lib/geometry.js';
import type { FixedItem } from './reflow-fixed-cut-off.js';

export const reflowFixedTooTallRule: RuleMeta = {
  id: 'visual/reflow-fixed-too-tall',
  engine: 'engine-visual',
  wcag: ['1.4.10'],
  tier: 'violation',
  title: 'Fixed content taller than a 256 CSS px screen',
  description:
    'At 320 × 256 CSS px (what a 1280 × 1024 screen shows at 400% zoom) a fixed-position element such as a dialog, cookie banner or drawer is taller than the screen, and its text or controls run past the top or bottom edge with nothing to scroll them into view. Fixed content does not move when the page scrolls, so people who zoom in can never read or use that part.',
  fix: 'Keep fixed elements inside the screen and let them scroll: give them a max-height of 100% of the viewport (max-height: 100dvh, or top and bottom offsets) and overflow-y: auto, or stop fixing them on short screens with a media query such as (max-height: 400px).',
};

/** A fixed-position element at 320 × 256, measured by the probe, in viewport coordinates. */
export interface TallFixedMeasure {
  id: number;
  selector: string;
  /** Border box in viewport coordinates. */
  box: Box;
  /**
   * Text lines and controls it paints outside any box that scrolls vertically, each cut by the
   * boxes around it that clip their overflow (so only the painted part).
   */
  items: FixedItem[];
  /**
   * Boxes in it (or itself) that scroll vertically, with the edges their content shows between
   * (the padding box inset by the padding): people scroll them to reach their content.
   */
  scrollers: { selector: string; top: number; bottom: number }[];
}

export interface TallCutOffItem extends FixedItem {
  /** Px of the item past the viewport's top and bottom edges together. */
  hidden: number;
}

export interface TallFixedResult {
  /** Text and controls painted past the top or bottom edge, where nothing scrolls them. */
  items: TallCutOffItem[];
  /** Scrolling boxes whose content edge is past the top or bottom of the screen, and by how much. */
  scrollers: { selector: string; hidden: number }[];
}

/** Text overhanging the edge by this much or less is anti-aliasing or line-height slack. */
const MIN_TEXT_HIDDEN = 2;
/**
 * A scrolling box can hide this much past an edge before a question is worth asking: less than a
 * short line of text.
 */
const MIN_SCROLLER_HIDDEN = 8;

const intersectsX = (b: Box, width: number) => b.x < width && b.x + b.width > 0;

/**
 * The text and controls of a fixed element that can't be seen at this viewport height, and its
 * scrolling boxes that run past the top or bottom (pure). Counted, like `cutOffItems` across the
 * width:
 *
 * - text whose painted line runs past the top or bottom by more than 2px,
 * - a control with at least half its height past an edge,
 * - text or a control wholly past an edge while inside the fixed element's own box.
 *
 * Not counted: a fixed element entirely off screen (a drawer or sheet waiting to slide in), items
 * outside the viewport's width (`visual/reflow-fixed-cut-off`), text pushed far outside its own
 * box on purpose, and content inside a box that scrolls vertically (people can scroll it into
 * view; the box itself is listed when its content edge runs past the screen).
 */
export function tallFixedCutOff(
  m: TallFixedMeasure,
  viewport: { width: number; height: number },
): TallFixedResult {
  const { width, height } = viewport;
  const root = m.box;
  const none: TallFixedResult = { items: [], scrollers: [] };
  if (root.y >= height || root.y + root.height <= 0 || !intersectsX(root, width)) return none;
  const items: TallCutOffItem[] = [];
  for (const item of m.items) {
    const b = item.box;
    if (b.width <= 0 || b.height <= 0 || !intersectsX(b, width)) continue;
    const top = b.y;
    const bottom = b.y + b.height;
    if (bottom <= 0 || top >= height) {
      const inRoot = bottom > root.y && top < root.y + root.height;
      if (inRoot) items.push({ ...item, hidden: b.height });
      continue;
    }
    const hidden = Math.max(0, -top) + Math.max(0, bottom - height);
    const counts =
      item.kind === 'text' ? hidden > MIN_TEXT_HIDDEN : hidden > 0 && hidden >= b.height / 2;
    if (counts) items.push({ ...item, hidden });
  }
  const scrollers = m.scrollers
    .map((s) => ({
      selector: s.selector,
      hidden: Math.max(0, -s.top) + Math.max(0, s.bottom - height),
    }))
    .filter((s) => s.hidden > MIN_SCROLLER_HIDDEN);
  return { items, scrollers };
}

/**
 * The tier for a fixed element's result (pure), or undefined when nothing is cut off:
 *
 * - `violation`: text or a control is past the top or bottom where nothing scrolls it, and the
 *   element fits the page's own viewport (so the 256 px height is what cuts it off);
 * - `needs-review`: only a scrolling box runs past the edge (most of its content can be scrolled
 *   into view, the last part may not), or the element is cut off at the page's own viewport too
 *   (a sheet that peeks in from the bottom on purpose, for example).
 */
export function tallFixedTier(r: TallFixedResult, cutAtFullSize: boolean): Tier | undefined {
  if (r.items.length) return cutAtFullSize ? 'needs-review' : 'violation';
  return r.scrollers.length ? 'needs-review' : undefined;
}

export const REFLOW_FIXED_TOO_TALL_QUESTION =
  'At 320 × 256 CSS px this fixed element runs past the top or bottom of the screen. Its content scrolls, or it is cut off at full size too, so some of it may still be reachable. Can people who zoom in read and use all of its content, for example by scrolling inside it or by closing it?';
